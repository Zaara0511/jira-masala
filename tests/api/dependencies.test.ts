import { describe, expect, it } from "vitest";

import { EmulatorError } from "../emulator/appwrite-emulator";
import { call, emulator, seedMember, seedProject, seedTask, seedTwoWorkspaces, seedUser, useEmulator } from "../support/api";

useEmulator();

const link = (session: string, blockerId: string, blockedId: string) =>
  call("/api/dependencies", { session, json: { blockerId, blockedId } });

function chainFixture() {
  const ctx = seedTwoWorkspaces();
  const base = { workspaceId: ctx.a.workspace.$id, projectId: ctx.projectA.$id, assigneeId: ctx.a.member.$id };
  const auth = seedTask({ ...base, name: "Authentication API", status: "IN_PROGRESS" });
  const login = seedTask({ ...base, name: "User Login" });
  const dash = seedTask({ ...base, name: "Dashboard" });
  return { ...ctx, base, auth, login, dash };
}

describe("Dependencies API: create, read, delete", () => {
  it("links two stories and reports blocked status both ways", async () => {
    const { alice, auth, login } = chainFixture();
    const res = await link(alice.session, auth.$id, login.$id);
    expect(res.status).toBe(200);

    const forLogin = await call(`/api/dependencies?taskId=${login.$id}`, { session: alice.session });
    expect(forLogin.body.data.isBlocked).toBe(true);
    expect(forLogin.body.data.blockedBy.map((s: { name: string }) => s.name)).toEqual(["Authentication API"]);

    const forAuth = await call(`/api/dependencies?taskId=${auth.$id}`, { session: alice.session });
    expect(forAuth.body.data.blocks.map((s: { name: string }) => s.name)).toEqual(["User Login"]);
    expect(forAuth.body.data.isBlocked).toBe(false);

    // The activity log records it on the blocked story.
    expect(emulator.all("activities").some((a) => a.entityId === login.$id && /blocked by "Authentication API"/.test(String(a.description)))).toBe(true);
  });

  it("a finished blocker no longer blocks", async () => {
    const { alice, auth, login } = chainFixture();
    await link(alice.session, auth.$id, login.$id);
    await call(`/api/tasks/${auth.$id}`, { method: "PATCH", session: alice.session, json: { status: "DONE" } });
    const res = await call(`/api/dependencies?taskId=${login.$id}`, { session: alice.session });
    expect(res.body.data.isBlocked).toBe(false);
    expect(res.body.data.blockedBy[0]).toMatchObject({ name: "Authentication API", done: true });
  });

  it("the stories list carries a dependency summary", async () => {
    const { alice, a, auth, login, dash } = chainFixture();
    await link(alice.session, auth.$id, login.$id);
    await link(alice.session, auth.$id, dash.$id);
    const res = await call(`/api/tasks?workspaceId=${a.workspace.$id}&limit=25`, { session: alice.session });
    const byName = Object.fromEntries(res.body.data.documents.map((t: { name: string; dependencies: unknown }) => [t.name, t.dependencies]));
    expect(byName["User Login"]).toEqual({ blockedBy: 1, openBlockers: 1, blocking: 0 });
    expect(byName["Authentication API"]).toEqual({ blockedBy: 0, openBlockers: 0, blocking: 2 });
  });

  it("removes a link", async () => {
    const { alice, auth, login } = chainFixture();
    const created = await link(alice.session, auth.$id, login.$id);
    const del = await call(`/api/dependencies/${created.body.data.$id}`, { method: "DELETE", session: alice.session });
    expect(del.status).toBe(200);
    const res = await call(`/api/dependencies?taskId=${login.$id}`, { session: alice.session });
    expect(res.body.data.blockedBy).toEqual([]);
    expect((await call(`/api/dependencies/${created.body.data.$id}`, { method: "DELETE", session: alice.session })).status).toBe(404);
  });

  it("returns a graph with layers in chain order", async () => {
    const { alice, a, projectA, auth, login, dash } = chainFixture();
    await link(alice.session, auth.$id, login.$id);
    await link(alice.session, login.$id, dash.$id);
    const res = await call(`/api/dependencies/graph?workspaceId=${a.workspace.$id}&projectId=${projectA.$id}`, { session: alice.session });
    expect(res.status).toBe(200);
    const layer = Object.fromEntries(res.body.data.nodes.map((n: { name: string; layer: number }) => [n.name, n.layer]));
    expect(layer).toEqual({ "Authentication API": 0, "User Login": 1, Dashboard: 2 });
    expect(res.body.data.edges).toHaveLength(2);
    expect(res.body.data.nodes.find((n: { name: string }) => n.name === "User Login").blocked).toBe(true);
  });
});

describe("Dependencies API: validation", () => {
  it("rejects a self link", async () => {
    const { alice, auth } = chainFixture();
    const res = await link(alice.session, auth.$id, auth.$id);
    expect(res.status).toBe(400);
  });

  it("rejects a duplicate", async () => {
    const { alice, auth, login } = chainFixture();
    await link(alice.session, auth.$id, login.$id);
    const res = await link(alice.session, auth.$id, login.$id);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/already blocked by/);
  });

  it("rejects direct and indirect cycles, naming the loop", async () => {
    const { alice, auth, login, dash } = chainFixture();
    await link(alice.session, auth.$id, login.$id);
    await link(alice.session, login.$id, dash.$id);
    const back = await link(alice.session, login.$id, auth.$id);
    expect(back.status).toBe(409);
    const indirect = await link(alice.session, dash.$id, auth.$id);
    expect(indirect.status).toBe(409);
    expect(indirect.body.error).toContain('"Authentication API" blocks "User Login" blocks "Dashboard"');
    expect(emulator.all("dependencies")).toHaveLength(2);
  });

  it("two identical concurrent requests create exactly one link", async () => {
    const { alice, auth, login } = chainFixture();
    const results = await Promise.all([1, 2, 3].map(() => link(alice.session, auth.$id, login.$id)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);
    expect(emulator.all("dependencies")).toHaveLength(1);
  });

  it("allows links across projects of the same workspace", async () => {
    const { alice, a, base, login } = chainFixture();
    const mobile = seedProject(a.workspace.$id, "Mobile");
    const mobileLogin = seedTask({ ...base, projectId: mobile.$id, name: "Mobile login" });
    const res = await link(alice.session, login.$id, mobileLogin.$id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ blockerProjectId: base.projectId, blockedProjectId: mobile.$id });
  });

  it("rejects unknown fields", async () => {
    const { alice, auth, login } = chainFixture();
    const res = await call("/api/dependencies", { session: alice.session, json: { blockerId: auth.$id, blockedId: login.$id, extra: 1 } });
    expect(res.status).toBe(400);
  });
});

describe("Dependencies API: authorisation and isolation", () => {
  it("requires a session", async () => {
    const { auth, login } = chainFixture();
    expect((await call("/api/dependencies", { json: { blockerId: auth.$id, blockedId: login.$id } })).status).toBe(401);
    expect((await call(`/api/dependencies?taskId=${login.$id}`)).status).toBe(401);
  });

  it("a non-member can neither read nor create links (403)", async () => {
    const { bob, auth, login } = chainFixture();
    expect((await link(bob.session, auth.$id, login.$id)).status).toBe(403);
    expect((await call(`/api/dependencies?taskId=${login.$id}`, { session: bob.session })).status).toBe(403);
  });

  it("never links stories across workspaces, and does not reveal the other story", async () => {
    const { alice, login, taskB } = chainFixture();
    const res = await link(alice.session, taskB.$id, login.$id);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("The blocking story is not in this workspace");
    expect(JSON.stringify(res.body)).not.toContain("Task B");
  });

  it("a member of another workspace cannot delete a link or read the graph", async () => {
    const { alice, bob, a, auth, login } = chainFixture();
    const created = await link(alice.session, auth.$id, login.$id);
    expect((await call(`/api/dependencies/${created.body.data.$id}`, { method: "DELETE", session: bob.session })).status).toBe(403);
    expect((await call(`/api/dependencies/graph?workspaceId=${a.workspace.$id}`, { session: bob.session })).status).toBe(403);
  });

  it("a project from another workspace is rejected on the graph", async () => {
    const { alice, a, projectB } = chainFixture();
    expect((await call(`/api/dependencies/graph?workspaceId=${a.workspace.$id}&projectId=${projectB.$id}`, { session: alice.session })).status).toBe(400);
  });

  it("any member (not only admins) can manage links in their workspace", async () => {
    const { a, auth, login } = chainFixture();
    const dan = seedUser("Dan");
    seedMember(a.workspace.$id, dan.user, "MEMBER");
    expect((await link(dan.session, auth.$id, login.$id)).status).toBe(200);
  });
});

describe("Dependencies API: deletion safety", () => {
  it("deleting a story removes its links in both directions", async () => {
    const { alice, auth, login, dash } = chainFixture();
    await link(alice.session, auth.$id, login.$id);
    await link(alice.session, login.$id, dash.$id);
    await call(`/api/tasks/${login.$id}`, { method: "DELETE", session: alice.session });
    expect(emulator.all("dependencies")).toHaveLength(0);
  });

  it("deleting a project removes links touching its stories, including cross-project ones", async () => {
    const { alice, a, base, auth, login } = chainFixture();
    const other = seedProject(a.workspace.$id, "Other");
    const ext = seedTask({ ...base, projectId: other.$id, name: "External" });
    await link(alice.session, auth.$id, login.$id);
    await link(alice.session, ext.$id, login.$id);
    await call(`/api/projects/${base.projectId}`, { method: "DELETE", session: alice.session });
    expect(emulator.all("dependencies")).toHaveLength(0);
  });

  it("moving a story to another project keeps its links pointing at the new project", async () => {
    const { alice, a, auth, login } = chainFixture();
    await link(alice.session, auth.$id, login.$id);
    const other = seedProject(a.workspace.$id, "Other");
    await call(`/api/tasks/${login.$id}`, { method: "PATCH", session: alice.session, json: { projectId: other.$id } });
    expect(emulator.all("dependencies")[0]).toMatchObject({ blockedProjectId: other.$id });
  });
});

describe("Dependencies on an Appwrite project that has not been migrated", () => {
  it("story lists, deletes and insights keep working; creating a link answers 503", async () => {
    const { alice, a, auth, login } = chainFixture();
    // Every call to the dependencies collection fails as if it did not exist
    // (faults are cleared before each test by useEmulator).
    emulator.faults.push((_method, path) =>
      path.includes("/collections/dependencies/")
        ? new EmulatorError(404, "collection_not_found", "Collection with the requested ID could not be found.")
        : null,
    );
    const list = await call(`/api/tasks?workspaceId=${a.workspace.$id}&limit=10`, { session: alice.session });
    expect(list.status).toBe(200);
    const create = await link(alice.session, auth.$id, login.$id);
    expect(create.status).toBe(503);
    const del = await call(`/api/tasks/${auth.$id}`, { method: "DELETE", session: alice.session });
    expect(del.status).toBe(200);
    const bottlenecks = await call(`/api/insights/bottlenecks?workspaceId=${a.workspace.$id}`, { session: alice.session });
    expect(bottlenecks.status).toBe(200);
  });
});

describe("Insights use real dependency data", () => {
  it("Bottleneck Finder and Change Impact reflect recorded links end to end", async () => {
    const { alice, a, auth, login, dash } = chainFixture();
    await link(alice.session, auth.$id, login.$id);
    await link(alice.session, login.$id, dash.$id);
    const report = await call(`/api/insights/bottlenecks?workspaceId=${a.workspace.$id}`, { session: alice.session });
    const kinds = report.body.data.bottlenecks.map((b: { kind: string }) => b.kind);
    expect(kinds).toContain("BLOCKED_STORIES");

    const impact = await call("/api/insights/change-impact", {
      session: alice.session,
      json: { taskId: auth.$id, changes: { dueDate: "2031-06-01" } },
    });
    expect(impact.status).toBe(200);
    expect(impact.body.data.dependencies.direct.map((d: { name: string }) => d.name)).toEqual(["User Login"]);
    expect(impact.body.data.dependencies.downstream.map((d: { name: string }) => d.name)).toEqual(["Dashboard"]);
  });
});
