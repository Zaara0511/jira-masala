import { describe, expect, it } from "vitest";

import { call, emulator, seedComment, seedMember, seedProject, seedTask, seedTwoWorkspaces, seedUser, useEmulator } from "../support/api";

useEmulator();

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe("Insights API: authorisation", () => {
  it("requires a session for every endpoint", async () => {
    const { a, taskA } = seedTwoWorkspaces();
    expect((await call(`/api/insights/bottlenecks?workspaceId=${a.workspace.$id}`)).status).toBe(401);
    expect((await call(`/api/insights/handover?workspaceId=${a.workspace.$id}&memberId=${a.member.$id}`)).status).toBe(401);
    expect((await call(`/api/insights/change-impact`, { json: { taskId: taskA.$id, changes: {} } })).status).toBe(401);
  });

  it("refuses another workspace's data with 403", async () => {
    const { bob, a, taskA } = seedTwoWorkspaces();
    const asBob = { session: bob.session };
    expect((await call(`/api/insights/bottlenecks?workspaceId=${a.workspace.$id}`, asBob)).status).toBe(403);
    expect((await call(`/api/insights/handover?workspaceId=${a.workspace.$id}&memberId=${a.member.$id}`, asBob)).status).toBe(403);
    expect((await call(`/api/insights/change-impact`, { ...asBob, json: { taskId: taskA.$id, changes: { weight: 5 } } })).status).toBe(403);
  });

  it("rejects a project or member from another workspace (no cross-workspace mixing)", async () => {
    const { alice, a, b, projectB } = seedTwoWorkspaces();
    const asAlice = { session: alice.session };
    expect((await call(`/api/insights/bottlenecks?workspaceId=${a.workspace.$id}&projectId=${projectB.$id}`, asAlice)).status).toBe(400);
    expect((await call(`/api/insights/handover?workspaceId=${a.workspace.$id}&memberId=${b.member.$id}`, asAlice)).status).toBe(400);
  });

  it("will not preview a reassignment to someone outside the story's workspace", async () => {
    const { alice, b, taskA } = seedTwoWorkspaces();
    const res = await call(`/api/insights/change-impact`, { session: alice.session, json: { taskId: taskA.$id, changes: { assigneeId: b.member.$id } } });
    expect(res.status).toBe(400);
  });

  it("returns 404 for a missing story and 400 for unknown change fields", async () => {
    const { alice, taskA } = seedTwoWorkspaces();
    expect((await call(`/api/insights/change-impact`, { session: alice.session, json: { taskId: "nope", changes: {} } })).status).toBe(404);
    expect((await call(`/api/insights/change-impact`, { session: alice.session, json: { taskId: taskA.$id, changes: { name: "x" } } })).status).toBe(400);
  });

  it("is read-only: computing insights writes nothing", async () => {
    const { alice, a, taskA } = seedTwoWorkspaces();
    const before = JSON.stringify(emulator.all("tasks")) + emulator.all("activities").length;
    await call(`/api/insights/bottlenecks?workspaceId=${a.workspace.$id}`, { session: alice.session });
    await call(`/api/insights/handover?workspaceId=${a.workspace.$id}&memberId=${a.member.$id}`, { session: alice.session });
    await call(`/api/insights/change-impact`, { session: alice.session, json: { taskId: taskA.$id, changes: { weight: 13 } } });
    expect(JSON.stringify(emulator.all("tasks")) + emulator.all("activities").length).toBe(before);
  });
});

describe("Insights API: real data path", () => {
  it("measures time in review from Kanban moves recorded by bulk-update", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const t1 = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, name: "Pay API", status: "IN_PROGRESS" });
    const t2 = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, name: "Pay UI", status: "IN_PROGRESS" });

    const moved = await call(`/api/tasks/bulk-update`, {
      session: alice.session,
      json: { tasks: [{ $id: t1.$id, status: "IN_REVIEW", position: 1000 }, { $id: t2.$id, status: "IN_REVIEW", position: 2000 }] },
    });
    expect(moved.status).toBe(200);

    // One activity per status change, with the story id and both statuses.
    const logged = emulator.all("activities").filter((x) => x.action === "status_changed");
    expect(logged.map((x) => x.entityId).sort()).toEqual([t1.$id, t2.$id].sort());
    expect(JSON.parse(String(logged[0].metadata))).toEqual({ previousStatus: "IN_PROGRESS", newStatus: "IN_REVIEW" });

    const res = await call(`/api/insights/bottlenecks?workspaceId=${a.workspace.$id}&projectId=${projectA.$id}`, { session: alice.session });
    expect(res.status).toBe(200);
    const queue = res.body.data.bottlenecks.find((b: { kind: string }) => b.kind === "REVIEW_QUEUE");
    expect(queue).toBeDefined();
    expect(queue.tasks.map((t: { name: string }) => t.name).sort()).toEqual(["Pay API", "Pay UI"]);
    expect(queue.tasks.every((t: { timeSource: string }) => t.timeSource === "history")).toBe(true);
    expect(queue.confidence).toBe("measured");
  });

  it("a pure reorder still logs one summary entry and no status change", async () => {
    const { alice, a, taskA } = seedTwoWorkspaces();
    await call(`/api/tasks/bulk-update`, { session: alice.session, json: { tasks: [{ $id: taskA.$id, status: "TODO", position: 3000 }] } });
    const entries = emulator.all("activities").filter((x) => x.workspaceId === a.workspace.$id);
    expect(entries).toHaveLength(1);
    expect(entries[0].action).toBe("updated");
  });

  it("records old and new due dates and assignees on a story update", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const carol = seedUser("Carol");
    const carolMember = seedMember(a.workspace.$id, carol.user);
    const t = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, dueDate: `${day(10)}T00:00:00.000Z` });
    const res = await call(`/api/tasks/${t.$id}`, { method: "PATCH", session: alice.session, json: { dueDate: day(12), assigneeId: carolMember.$id } });
    expect(res.status).toBe(200);
    const entry = emulator.all("activities").find((x) => x.entityId === t.$id)!;
    expect(JSON.parse(String(entry.metadata))).toMatchObject({
      previousDueDate: day(10),
      newDueDate: day(12),
      previousAssigneeId: a.member.$id,
      newAssigneeId: carolMember.$id,
    });
    expect(entry.description).toContain(`Due date changed from ${day(10)} to ${day(12)}`);
  });

  it("builds a handover brief with unanswered questions from real comments", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const carol = seedUser("Carol");
    const carolMember = seedMember(a.workspace.$id, carol.user);
    const t = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: carolMember.$id, name: "Invoices", status: "IN_PROGRESS", dueDate: `${day(-2)}T00:00:00.000Z` });
    seedComment(t, { $id: alice.user.$id, name: "Alice" }, "Do invoices need VAT numbers?");

    const res = await call(`/api/insights/handover?workspaceId=${a.workspace.$id}&memberId=${carolMember.$id}`, { session: alice.session });
    expect(res.status).toBe(200);
    const brief = res.body.data;
    expect(brief.memberName).toBe("Carol");
    expect(brief.counts).toMatchObject({ open: 1, overdue: 1, unansweredQuestions: 1 });
    expect(brief.unansweredQuestions[0]).toMatchObject({ taskName: "Invoices", authorName: "Alice" });
    expect(brief.needsAttention[0].flags).toEqual(expect.arrayContaining(["overdue", "unanswered-question"]));
    expect(brief.candidateOwners.map((c: { memberName: string }) => c.memberName)).toContain("Alice");
  });

  it("previews a reassignment's effect on both people", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const carol = seedUser("Carol");
    const carolMember = seedMember(a.workspace.$id, carol.user);
    const t = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, weight: 8 });
    const res = await call(`/api/insights/change-impact`, { session: alice.session, json: { taskId: t.$id, changes: { assigneeId: carolMember.$id } } });
    expect(res.status).toBe(200);
    const roles = res.body.data.workload.map((w: { memberName: string; role: string }) => `${w.memberName}:${w.role}`);
    expect(roles).toEqual(expect.arrayContaining(["Alice:current assignee", "Carol:new assignee"]));
  });

  it("a member who is not an admin can read insights for their own workspace", async () => {
    const { a, projectA } = seedTwoWorkspaces();
    const dan = seedUser("Dan");
    seedMember(a.workspace.$id, dan.user);
    seedProject(a.workspace.$id, "Other");
    expect(projectA.workspaceId).toBe(a.workspace.$id);
    const res = await call(`/api/insights/bottlenecks?workspaceId=${a.workspace.$id}`, { session: dan.session });
    expect(res.status).toBe(200);
    expect(res.body.data.snapshot.open).toBe(1);
  });
});
