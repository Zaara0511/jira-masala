import { describe, expect, it } from "vitest";

import {
  call,
  emulator,
  seedComment,
  seedMember,
  seedProject,
  seedTask,
  seedTwoWorkspaces,
  seedUser,
  seedWorkspace,
  useEmulator,
} from "../support/api";

useEmulator();

const newTask = (over: Record<string, unknown>) => ({
  name: "New story",
  status: "TODO",
  dueDate: "2030-01-01",
  ...over,
});

describe("BUG-01: cross-workspace references on tasks", () => {
  it("rejects a projectId from another workspace", async () => {
    const { alice, a, projectB } = seedTwoWorkspaces();
    const res = await call("/api/tasks", {
      session: alice.session,
      json: newTask({ workspaceId: a.workspace.$id, projectId: projectB.$id, assigneeId: a.member.$id }),
    });
    expect(res.status).toBe(400);
    expect(emulator.all("tasks").filter((t) => t.projectId === projectB.$id)).toHaveLength(1);
  });

  it("rejects an assigneeId that is a member of another workspace", async () => {
    const { alice, a, b, projectA } = seedTwoWorkspaces();
    const res = await call("/api/tasks", {
      session: alice.session,
      json: newTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: b.member.$id }),
    });
    expect(res.status).toBe(400);
    // No notification may leak to the other workspace's member.
    expect(emulator.all("notifications")).toHaveLength(0);
  });

  it("rejects a projectId that does not exist", async () => {
    const { alice, a } = seedTwoWorkspaces();
    const res = await call("/api/tasks", {
      session: alice.session,
      json: newTask({ workspaceId: a.workspace.$id, projectId: "nonexistent123", assigneeId: a.member.$id }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects a PATCH that moves a task to another workspace's project or member", async () => {
    const { alice, b, projectB, taskA } = seedTwoWorkspaces();
    const r1 = await call(`/api/tasks/${taskA.$id}`, { method: "PATCH", session: alice.session, json: { projectId: projectB.$id } });
    expect(r1.status).toBe(400);
    const r2 = await call(`/api/tasks/${taskA.$id}`, { method: "PATCH", session: alice.session, json: { assigneeId: b.member.$id } });
    expect(r2.status).toBe(400);
    expect(emulator.collection("tasks").get(taskA.$id)!.projectId).toBe(taskA.projectId);
  });

  it("rejects a PATCH that tries to change workspaceId", async () => {
    const { alice, b, taskA } = seedTwoWorkspaces();
    const res = await call(`/api/tasks/${taskA.$id}`, { method: "PATCH", session: alice.session, json: { workspaceId: b.workspace.$id } });
    expect(res.status).toBe(400);
  });

  it("still creates a task with valid same-workspace references", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const res = await call("/api/tasks", {
      session: alice.session,
      json: newTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id }),
    });
    expect(res.status).toBe(200);
    expect(res.body.data.projectId).toBe(projectA.$id);
  });

  it("does not let a non-member create a task by supplying someone else's workspaceId", async () => {
    const { bob, a, projectA } = seedTwoWorkspaces();
    const res = await call("/api/tasks", {
      session: bob.session,
      json: newTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: "x" }),
    });
    expect(res.status).toBe(403);
  });
});

describe("Comments access control (found while investigating BUG-01)", () => {
  it("does not let a non-member read or post comments on another workspace's task", async () => {
    const { alice, bob, taskB } = seedTwoWorkspaces();
    seedComment(taskB, bob.user, "secret plan");

    const read = await call(`/api/comments?taskId=${taskB.$id}`, { session: alice.session });
    expect(read.status).toBe(403);

    const post = await call("/api/comments", { session: alice.session, json: { taskId: taskB.$id, content: "hi" } });
    expect(post.status).toBe(403);
    expect(emulator.all("comments")).toHaveLength(1);
  });
});

describe("BUG-02: workspace deletion cascades", () => {
  it("removes projects, tasks, members, comments, notifications and activities", async () => {
    const { alice, bob, a, b, projectA, taskA } = seedTwoWorkspaces();
    const carol = seedUser("Carol");
    seedMember(a.workspace.$id, carol.user);
    seedComment(taskA, alice.user);
    emulator.insert("notifications", { workspaceId: a.workspace.$id, recipientId: carol.user.$id, title: "x", isRead: false });
    emulator.insert("activities", { workspaceId: a.workspace.$id, userId: alice.user.$id, action: "created" });
    // More than one Appwrite page of tasks, to prove pagination is followed.
    for (let i = 0; i < 30; i++) {
      seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, name: `bulk ${i}` });
    }

    const res = await call(`/api/workspaces/${a.workspace.$id}`, { method: "DELETE", session: alice.session });
    expect(res.status).toBe(200);

    const wsA = a.workspace.$id;
    for (const collection of ["projects", "tasks", "members", "comments", "notifications", "activities"]) {
      expect(emulator.all(collection).filter((d) => d.workspaceId === wsA), collection).toHaveLength(0);
    }
    expect(emulator.collection("workspaces").has(wsA)).toBe(false);

    // Workspace B is untouched.
    expect(emulator.collection("workspaces").has(b.workspace.$id)).toBe(true);
    expect(emulator.all("tasks").filter((t) => t.workspaceId === b.workspace.$id)).toHaveLength(1);

    // The deleted workspace's data is no longer reachable through the API.
    const tasks = await call(`/api/tasks?workspaceId=${wsA}`, { session: alice.session });
    expect(tasks.status).toBe(403);
    const task = await call(`/api/tasks/${taskA.$id}`, { session: alice.session });
    expect(task.status).toBe(404);
    const project = await call(`/api/projects/${projectA.$id}`, { session: alice.session });
    expect(project.status).toBe(404);
    // Bob's view of his own workspace is unaffected.
    const bobTasks = await call(`/api/tasks?workspaceId=${b.workspace.$id}`, { session: bob.session });
    expect(bobTasks.status).toBe(200);
  });

  it("refuses deletion by a MEMBER with 403 and deletes nothing", async () => {
    const { a } = seedTwoWorkspaces();
    const carol = seedUser("Carol");
    seedMember(a.workspace.$id, carol.user);
    const res = await call(`/api/workspaces/${a.workspace.$id}`, { method: "DELETE", session: carol.session });
    expect(res.status).toBe(403);
    expect(emulator.collection("workspaces").has(a.workspace.$id)).toBe(true);
  });

  it("can be retried after a failure part-way through and finishes the cleanup", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id });

    let failed = false;
    emulator.faults.push((method, path) => {
      if (!failed && method === "DELETE" && path.includes("/collections/projects/")) {
        failed = true;
        return Object.assign(new Error("boom"), { code: 503, type: "general_server_error" }) as never;
      }
      return null;
    });
    const first = await call(`/api/workspaces/${a.workspace.$id}`, { method: "DELETE", session: alice.session });
    expect(first.status).toBe(500);
    // The admin is still a member, so the deletion can be retried.
    const retry = await call(`/api/workspaces/${a.workspace.$id}`, { method: "DELETE", session: alice.session });
    expect(retry.status).toBe(200);
    expect(emulator.all("projects").filter((p) => p.workspaceId === a.workspace.$id)).toHaveLength(0);
    expect(emulator.all("members").filter((m) => m.workspaceId === a.workspace.$id)).toHaveLength(0);
  });
});

describe("BUG-03: project deletion removes its stories", () => {
  it("deletes the project's tasks and their comments, leaving other projects alone", async () => {
    const { alice, a, projectA, taskA } = seedTwoWorkspaces();
    const other = seedProject(a.workspace.$id, "Other");
    const otherTask = seedTask({ workspaceId: a.workspace.$id, projectId: other.$id, assigneeId: a.member.$id });
    seedComment(taskA, alice.user);

    const res = await call(`/api/projects/${projectA.$id}`, { method: "DELETE", session: alice.session });
    expect(res.status).toBe(200);

    expect(emulator.all("tasks").filter((t) => t.projectId === projectA.$id)).toHaveLength(0);
    expect(emulator.all("comments").filter((c) => c.taskId === taskA.$id)).toHaveLength(0);
    expect(emulator.collection("tasks").has(otherTask.$id)).toBe(true);

    // "My Stories" (GET /tasks for the workspace) keeps working.
    const list = await call(`/api/tasks?workspaceId=${a.workspace.$id}`, { session: alice.session });
    expect(list.status).toBe(200);
    expect(list.body.data.documents.map((t: { $id: string }) => t.$id)).toEqual([otherTask.$id]);
  });

  it("tolerates legacy orphaned stories whose project was already deleted", async () => {
    const { alice, a } = seedTwoWorkspaces();
    const orphan = seedTask({ workspaceId: a.workspace.$id, projectId: "deleted-project", assigneeId: a.member.$id, name: "Orphan" });

    const list = await call(`/api/tasks?workspaceId=${a.workspace.$id}`, { session: alice.session });
    expect(list.status).toBe(200);
    const found = list.body.data.documents.find((t: { $id: string }) => t.$id === orphan.$id);
    expect(found.project).toBeNull();

    const single = await call(`/api/tasks/${orphan.$id}`, { session: alice.session });
    expect(single.status).toBe(200);
    expect(single.body.data.project).toBeNull();
  });
});

describe("BUG-04: empty workspaces and projects return valid empty states", () => {
  it("returns 200 with an empty list for a new workspace", async () => {
    const alice = seedUser("Alice");
    const { workspace } = seedWorkspace("Fresh", alice.user);
    // A member record in another workspace whose Appwrite user was deleted:
    // the old code listed *all* members when there were no tasks and crashed
    // looking that user up.
    emulator.insert("members", { workspaceId: "other", userId: "deleted-user", role: "MEMBER" });

    const res = await call(`/api/tasks?workspaceId=${workspace.$id}`, { session: alice.session });
    expect(res.status).toBe(200);
    expect(res.body.data.documents).toEqual([]);
    expect(res.body.data.total).toBe(0);
  });

  it("returns 200 with an empty list for an empty project", async () => {
    const alice = seedUser("Alice");
    const { workspace } = seedWorkspace("Fresh", alice.user);
    const project = seedProject(workspace.$id);
    emulator.insert("members", { workspaceId: "other", userId: "deleted-user", role: "MEMBER" });

    const res = await call(`/api/tasks?workspaceId=${workspace.$id}&projectId=${project.$id}`, { session: alice.session });
    expect(res.status).toBe(200);
    expect(res.body.data.documents).toEqual([]);
  });

  it("still returns tasks when an assignee's user account has been deleted", async () => {
    const alice = seedUser("Alice");
    const { workspace } = seedWorkspace("WS", alice.user);
    const project = seedProject(workspace.$id);
    const ghost = emulator.insert("members", { workspaceId: workspace.$id, userId: "deleted-user", role: "MEMBER" });
    seedTask({ workspaceId: workspace.$id, projectId: project.$id, assigneeId: ghost.$id });

    const res = await call(`/api/tasks?workspaceId=${workspace.$id}`, { session: alice.session });
    expect(res.status).toBe(200);
    expect(res.body.data.documents[0].assignee.name).toBe("Unknown user");
  });
});
