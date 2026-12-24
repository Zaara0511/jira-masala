import { describe, expect, it } from "vitest";

import { call, emulator, seedProject, seedTask, seedTwoWorkspaces, useEmulator } from "../support/api";

/**
 * Sprints are off when NEXT_PUBLIC_APPWRITE_SPRINTS_ID is not set (the
 * default in tests). The emulator then has no `sprints` collection and no
 * `tasks.sprintId` attribute, like a database that was never set up for
 * sprints: any request that touched them would fail. Every other API test
 * file runs in this mode too.
 */
useEmulator();

describe("Sprints switched off (setting missing)", () => {
  it("the database really lacks the sprint schema in this mode", async () => {
    expect(process.env.NEXT_PUBLIC_APPWRITE_SPRINTS_ID).toBeUndefined();
    expect(emulator.missingSchema).toEqual({ collections: ["sprints", "epics"], attributes: { tasks: ["sprintId", "epicId"] } });
    const req = (path: string, init: RequestInit = {}) =>
      emulator.handle(new Request(`http://appwrite.test/v1${path}`, { ...init, headers: { "x-appwrite-key": "test-api-key", "content-type": "application/json" } }));
    expect((await req("/databases/db/collections/sprints/documents")).status).toBe(404);
    const { a, projectA } = seedTwoWorkspaces();
    const bad = await req("/databases/db/collections/tasks/documents", {
      method: "POST",
      body: JSON.stringify({ documentId: "unique()", data: { name: "x", workspaceId: a.workspace.$id, projectId: projectA.$id, sprintId: "s" } }),
    });
    expect(bad.status).toBe(400);
  });

  it("every sprint endpoint answers 404", async () => {
    const { alice, projectA, taskA } = seedTwoWorkspaces();
    const s = alice.session;
    expect((await call(`/api/sprints?projectId=${projectA.$id}`, { session: s })).status).toBe(404);
    expect((await call("/api/sprints", { session: s, json: { projectId: projectA.$id, name: "Sprint 1" } })).status).toBe(404);
    expect((await call("/api/sprints/x", { method: "PATCH", session: s, json: { name: "y" } })).status).toBe(404);
    expect((await call("/api/sprints/x", { method: "DELETE", session: s })).status).toBe(404);
    expect((await call("/api/sprints/x/start", { method: "POST", session: s })).status).toBe(404);
    expect((await call("/api/sprints/x/complete", { session: s, json: { moveTo: "backlog" } })).status).toBe(404);
    expect((await call("/api/sprints/x/stories", { session: s, json: { taskIds: [taskA.$id] } })).status).toBe(404);
    expect((await call(`/api/sprints/x/stories/${taskA.$id}`, { method: "DELETE", session: s })).status).toBe(404);
  });

  it("stories, boards and projects work exactly as before and never send sprint or epic fields", async () => {
    const { alice, a, projectA, taskA } = seedTwoWorkspaces();
    const projectC = seedProject(a.workspace.$id, "Project C");
    const ws = a.workspace.$id;
    const s = alice.session;

    const created = await call("/api/tasks", { session: s, json: { workspaceId: ws, projectId: projectA.$id, assigneeId: a.member.$id, name: "Off story", status: "TODO", dueDate: "2031-01-01" } });
    expect(created.status).toBe(200);
    expect(created.body.data).not.toHaveProperty("sprintId");
    expect((await call(`/api/tasks/${taskA.$id}`, { method: "PATCH", session: s, json: { name: "Edited", projectId: projectC.$id } })).status).toBe(200);
    expect((await call("/api/tasks/bulk-update", { session: s, json: { tasks: [{ $id: created.body.data.$id, status: "DONE", position: 1000 }] } })).status).toBe(200);
    const extra = seedTask({ workspaceId: ws, projectId: projectA.$id, assigneeId: a.member.$id, name: "Mover" });
    expect((await call(`/api/tasks/${extra.$id}/move`, { session: s, json: { status: "IN_PROGRESS" } })).status).toBe(200);
    expect((await call(`/api/tasks?workspaceId=${ws}&projectId=${projectA.$id}`, { session: s })).status).toBe(200);
    expect((await call(`/api/tasks/${extra.$id}`, { method: "DELETE", session: s })).status).toBe(200);
    expect((await call(`/api/projects/${projectC.$id}`, { method: "DELETE", session: s })).status).toBe(200);
    expect((await call(`/api/live?workspaceId=${ws}`, { session: s })).status).toBe(200);
    expect(emulator.all("tasks").every((t) => !("sprintId" in t) && !("epicId" in t))).toBe(true);
  });
});
