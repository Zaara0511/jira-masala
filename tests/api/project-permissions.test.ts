import { describe, expect, it } from "vitest";

import { call, emulator, seedMember, seedTwoWorkspaces, seedUser, useEmulator } from "../support/api";

useEmulator();

describe("Project deletion is admin-only", () => {
  it("refuses a regular member with 403 and deletes nothing", async () => {
    const { a, projectA, taskA } = seedTwoWorkspaces();
    const dan = seedUser("Dan");
    seedMember(a.workspace.$id, dan.user, "MEMBER");

    const res = await call(`/api/projects/${projectA.$id}`, { method: "DELETE", session: dan.session });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Only workspace admins can delete projects");
    expect(emulator.all("projects").some((p) => p.$id === projectA.$id)).toBe(true);
    expect(emulator.all("tasks").some((t) => t.$id === taskA.$id)).toBe(true);
  });

  it("project settings: a member cannot rename someone else's project, but can rename one they created", async () => {
    const { a, projectA } = seedTwoWorkspaces();
    const dan = seedUser("Dan");
    seedMember(a.workspace.$id, dan.user, "MEMBER");
    const rename = (projectId: string, name: string) => {
      const form = new FormData();
      form.set("name", name);
      return call(`/api/projects/${projectId}`, { method: "PATCH", session: dan.session, form });
    };

    // RBAC (Phase 2): editing project settings needs project admin.
    const denied = await rename(projectA.$id, "Renamed by Dan");
    expect(denied.status).toBe(403);
    expect(emulator.all("projects").find((p) => p.$id === projectA.$id)?.name).toBe("Project A");

    // Creating a project makes the creator its admin.
    const createForm = new FormData();
    createForm.set("name", "Dan's project");
    createForm.set("workspaceId", a.workspace.$id);
    const created = await call("/api/projects", { session: dan.session, form: createForm });
    expect(created.status).toBe(200);
    const allowed = await rename(created.body.data.$id, "Dan's renamed project");
    expect(allowed.status).toBe(200);
  });

  it("lets an admin delete the project and its stories", async () => {
    const { alice, projectA, taskA } = seedTwoWorkspaces();
    const res = await call(`/api/projects/${projectA.$id}`, { method: "DELETE", session: alice.session });
    expect(res.status).toBe(200);
    expect(emulator.all("tasks").some((t) => t.$id === taskA.$id)).toBe(false);
  });
});
