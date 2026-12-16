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

  it("still lets a regular member rename a project", async () => {
    const { a, projectA } = seedTwoWorkspaces();
    const dan = seedUser("Dan");
    seedMember(a.workspace.$id, dan.user, "MEMBER");
    const form = new FormData();
    form.set("name", "Renamed by Dan");
    const res = await call(`/api/projects/${projectA.$id}`, { method: "PATCH", session: dan.session, form });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe("Renamed by Dan");
  });

  it("lets an admin delete the project and its stories", async () => {
    const { alice, projectA, taskA } = seedTwoWorkspaces();
    const res = await call(`/api/projects/${projectA.$id}`, { method: "DELETE", session: alice.session });
    expect(res.status).toBe(200);
    expect(emulator.all("tasks").some((t) => t.$id === taskA.$id)).toBe(false);
  });
});
