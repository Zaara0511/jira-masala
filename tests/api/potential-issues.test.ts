import { describe, expect, it } from "vitest";

import { call, emulator, seedMember, seedTwoWorkspaces, seedUser, useEmulator } from "../support/api";

useEmulator();

describe("POT-04: stale updates are rejected instead of silently overwriting", () => {
  it("returns 409 when the story changed after the client loaded it", async () => {
    const { alice, taskA } = seedTwoWorkspaces();
    const loadedAt = String(taskA.$updatedAt);

    // Someone else changes the story first.
    await new Promise((r) => setTimeout(r, 5));
    const first = await call(`/api/tasks/${taskA.$id}`, { method: "PATCH", session: alice.session, json: { status: "IN_PROGRESS" } });
    expect(first.status).toBe(200);

    // The stale edit dialog then tries to save.
    const stale = await call(`/api/tasks/${taskA.$id}`, {
      method: "PATCH",
      session: alice.session,
      json: { status: "DONE", expectedUpdatedAt: loadedAt },
    });
    expect(stale.status).toBe(409);
    expect(emulator.collection("tasks").get(taskA.$id)!.status).toBe("IN_PROGRESS");
  });

  it("accepts an update whose expectedUpdatedAt is current", async () => {
    const { alice, taskA } = seedTwoWorkspaces();
    const res = await call(`/api/tasks/${taskA.$id}`, {
      method: "PATCH",
      session: alice.session,
      json: { status: "DONE", expectedUpdatedAt: String(taskA.$updatedAt) },
    });
    expect(res.status).toBe(200);
  });
});

describe("POT-12 / mentions", () => {
  it("notifies a mentioned member, including when the mention is followed by more words", async () => {
    const { alice, a, taskA } = seedTwoWorkspaces();
    const carol = seedUser("Carol Smith");
    seedMember(a.workspace.$id, carol.user);

    const res = await call("/api/comments", { session: alice.session, json: { taskId: taskA.$id, content: "@Carol Smith please review this" } });
    expect(res.status).toBe(200);
    const mentions = emulator.all("notifications").filter((n) => n.type === "COMMENT_MENTIONED");
    expect(mentions.map((n) => n.recipientId)).toEqual([carol.user.$id]);
  });

  it("does not notify you for mentioning yourself (intended)", async () => {
    const { alice, taskA } = seedTwoWorkspaces();
    await call("/api/comments", { session: alice.session, json: { taskId: taskA.$id, content: "@Alice note to self" } });
    expect(emulator.all("notifications").filter((n) => n.type === "COMMENT_MENTIONED")).toHaveLength(0);
  });

  it("does not notify people outside the workspace", async () => {
    const { alice, taskA } = seedTwoWorkspaces(); // Bob is only in workspace B
    await call("/api/comments", { session: alice.session, json: { taskId: taskA.$id, content: "@Bob are you there" } });
    expect(emulator.all("notifications").filter((n) => n.type === "COMMENT_MENTIONED")).toHaveLength(0);
  });
});

describe("POT-10: existing story weights are preserved", () => {
  it("keeps a legacy weight of 4 when another field is edited", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const task = emulator.insert("tasks", {
      name: "Legacy", status: "TODO", workspaceId: a.workspace.$id, projectId: projectA.$id,
      assigneeId: a.member.$id, dueDate: "2030-01-01T00:00:00.000Z", position: 1000, weight: 4,
    });
    const res = await call(`/api/tasks/${task.$id}`, { method: "PATCH", session: alice.session, json: { name: "Legacy renamed" } });
    expect(res.status).toBe(200);
    expect(emulator.collection("tasks").get(task.$id)!.weight).toBe(4);
  });
});
