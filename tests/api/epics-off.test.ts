import { describe, expect, it } from "vitest";

import { call, emulator, seedTwoWorkspaces, useEmulator } from "../support/api";

/**
 * Epics are off when NEXT_PUBLIC_APPWRITE_EPICS_ID is not set (the default in
 * tests): the emulator then has no `epics` collection and no `tasks.epicId`,
 * so any request that touched them would fail (see sprints-off.test.ts for
 * the story flows, which run with both features off).
 */
useEmulator();

describe("Epics switched off (setting missing)", () => {
  it("the database really lacks the epic schema in this mode", () => {
    expect(process.env.NEXT_PUBLIC_APPWRITE_EPICS_ID).toBeUndefined();
    expect(emulator.missingSchema?.collections).toContain("epics");
    expect(emulator.missingSchema?.attributes.tasks).toContain("epicId");
  });

  it("every epic endpoint answers 404", async () => {
    const { alice, projectA, taskA } = seedTwoWorkspaces();
    const s = alice.session;
    expect((await call(`/api/epics?projectId=${projectA.$id}`, { session: s })).status).toBe(404);
    expect((await call("/api/epics", { session: s, json: { projectId: projectA.$id, name: "E", color: "blue" } })).status).toBe(404);
    expect((await call("/api/epics/x", { method: "PATCH", session: s, json: { name: "y" } })).status).toBe(404);
    expect((await call("/api/epics/x", { method: "DELETE", session: s })).status).toBe(404);
    expect((await call("/api/epics/x/stories", { session: s, json: { taskIds: [taskA.$id] } })).status).toBe(404);
    expect((await call(`/api/epics/x/stories/${taskA.$id}`, { method: "DELETE", session: s })).status).toBe(404);
  });

  it("an epic filter in an old link is ignored instead of querying a missing field", async () => {
    const { alice, a, projectA } = seedTwoWorkspaces();
    const res = await call(`/api/tasks?workspaceId=${a.workspace.$id}&projectId=${projectA.$id}&epicId=whatever`, { session: alice.session });
    expect(res.status).toBe(200);
    expect(res.body.data.documents.map((t: { name: string }) => t.name)).toEqual(["Task A"]);
  });
});
