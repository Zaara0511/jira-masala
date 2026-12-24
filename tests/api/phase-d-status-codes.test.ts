import { describe, expect, it } from "vitest";

import { call, emulator, seedComment, seedMember, seedTwoWorkspaces, seedUser, useEmulator } from "../support/api";

useEmulator();

describe("BUG-08: missing or invalid IDs return 404/400, never 500", () => {
  it("returns 404 for every endpoint listed in the QA report", async () => {
    const { alice, a } = seedTwoWorkspaces();
    const s = alice.session;
    const cases: Array<[string, string, unknown?]> = [
      ["GET", "/api/tasks/nonexistentid"],
      ["PATCH", "/api/tasks/nonexistentid", { name: "x" }],
      ["DELETE", "/api/tasks/nonexistentid"],
      ["GET", "/api/comments?taskId=bad"],
      ["POST", "/api/comments", { taskId: "bad", content: "hi" }],
      ["PATCH", "/api/comments/bad", { content: "x" }],
      ["DELETE", "/api/comments/bad"],
      ["DELETE", "/api/projects/bad"],
      ["GET", "/api/projects/bad"],
      ["GET", "/api/workspaces/bad/info"],
      ["POST", "/api/workspaces/bad/join", { code: "ABC123" }],
      ["DELETE", "/api/members/bad"],
      ["PATCH", "/api/members/bad", { role: "MEMBER" }],
      ["POST", "/api/notifications/bad/read"],
      ["GET", `/api/projects/bad/health?workspaceId=${a.workspace.$id}`],
    ];
    for (const [method, path, json] of cases) {
      const res = await call(path, { method, session: s, json });
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(typeof res.body.error, `${method} ${path}`).toBe("string");
    }
  });

  it("returns 400 for a PATCH that only carries a workspaceId and for empty updates", async () => {
    const { alice, b, taskA } = seedTwoWorkspaces();
    expect((await call(`/api/tasks/${taskA.$id}`, { method: "PATCH", session: alice.session, json: { workspaceId: b.workspace.$id } })).status).toBe(400);
    expect((await call(`/api/tasks/${taskA.$id}`, { method: "PATCH", session: alice.session, json: {} })).status).toBe(400);
  });

  it("returns 401 for a wrong password and an expired session, and 409 for a duplicate sign-up", async () => {
    seedUser("Alice");
    const login = await call("/api/auth/login", { json: { email: "alice@example.com", password: "wrong-password" } });
    expect(login.status).toBe(401);
    expect(login.body.error).toBe("Invalid email or password");

    const expired = await call("/api/auth/current", { session: "expired-session" });
    expect(expired.status).toBe(401);

    const dup = await call("/api/auth/register", { json: { name: "Alice", email: "alice@example.com", password: "password123" } });
    expect(dup.status).toBe(409);
  });

  it("logs in with the right password and sets the session cookie", async () => {
    seedUser("Alice");
    const res = await call("/api/auth/login", { json: { email: "alice@example.com", password: "password123" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain("cwa-jira-clone-session=");
  });

  it("returns a generic 500 without internals when Appwrite itself fails", async () => {
    const { alice, a } = seedTwoWorkspaces();
    emulator.faults.push((method, path) => (path.includes("/collections/tasks/documents") ? (Object.assign(new Error("db down"), {}) as never) : null));
    const res = await call(`/api/tasks?workspaceId=${a.workspace.$id}`, { session: alice.session });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Internal server error" });
  });
});

describe("BUG-21: role and membership failures return 403, not 401", () => {
  it("returns 403 when a MEMBER tries admin-only actions", async () => {
    const { a } = seedTwoWorkspaces();
    const carol = seedUser("Carol");
    const carolMember = seedMember(a.workspace.$id, carol.user);
    const s = carol.session;
    const form = new FormData();
    form.append("name", "Renamed");

    expect((await call(`/api/workspaces/${a.workspace.$id}`, { method: "PATCH", session: s, form })).status).toBe(403);
    expect((await call(`/api/workspaces/${a.workspace.$id}/reset-invite-code`, { method: "POST", session: s })).status).toBe(403);
    expect((await call(`/api/workspaces/${a.workspace.$id}`, { method: "DELETE", session: s })).status).toBe(403);
    expect((await call(`/api/members/${a.member.$id}`, { method: "PATCH", session: s, json: { role: "MEMBER" } })).status).toBe(403);
    expect((await call(`/api/members/${a.member.$id}`, { method: "DELETE", session: s })).status).toBe(403);

    // The server explains why.
    const res = await call(`/api/workspaces/${a.workspace.$id}`, { method: "DELETE", session: s });
    // RBAC (Phase 2): deleting a workspace is owner-only.
    expect(res.body.error).toBe("Only the workspace owner can delete the workspace");

    // A member can still leave.
    expect((await call(`/api/members/${carolMember.$id}`, { method: "DELETE", session: s })).status).toBe(200);
  });

  it("returns 403 for a non-member on every workspace-scoped endpoint", async () => {
    const { alice, b, projectB, taskB } = seedTwoWorkspaces();
    const s = alice.session;
    const comment = seedComment(taskB, { $id: "bob", name: "Bob" });
    const paths: Array<[string, string, unknown?]> = [
      ["GET", `/api/workspaces/${b.workspace.$id}`],
      ["GET", `/api/workspaces/${b.workspace.$id}/analytics`],
      ["GET", `/api/tasks?workspaceId=${b.workspace.$id}`],
      ["GET", `/api/tasks/${taskB.$id}`],
      ["GET", `/api/projects?workspaceId=${b.workspace.$id}`],
      ["GET", `/api/projects/${projectB.$id}`],
      ["GET", `/api/projects/${projectB.$id}/analytics`],
      ["GET", `/api/projects/${projectB.$id}/health?workspaceId=${b.workspace.$id}`],
      ["GET", `/api/members?workspaceId=${b.workspace.$id}`],
      ["GET", `/api/members/me?workspaceId=${b.workspace.$id}`],
      ["GET", `/api/activities?workspaceId=${b.workspace.$id}`],
      ["GET", `/api/notifications?workspaceId=${b.workspace.$id}`],
      ["GET", `/api/search?workspaceId=${b.workspace.$id}&query=task`],
      ["DELETE", `/api/comments/${comment.$id}`],
    ];
    for (const [method, path, json] of paths) {
      const res = await call(path, { method, session: s, json });
      expect(res.status, `${method} ${path}`).toBe(403);
    }
  });

  it("tells the UI the caller's role", async () => {
    const { alice, a } = seedTwoWorkspaces();
    const res = await call(`/api/members/me?workspaceId=${a.workspace.$id}`, { session: alice.session });
    expect(res.status).toBe(200);
    // RBAC (Phase 2): the creator, still stored as ADMIN, is the workspace
    // owner until an OWNER is stored explicitly. Same powers as before, plus
    // managing owners; the permission list is what the UI uses.
    expect(res.body.data.role).toBe("OWNER");
    expect(res.body.data.permissions).toEqual(expect.arrayContaining(["workspace.delete", "workspace.members.changeRole"]));
  });

  it("never removes or downgrades the last admin", async () => {
    const { alice, a } = seedTwoWorkspaces();
    const carol = seedUser("Carol");
    seedMember(a.workspace.$id, carol.user);
    expect((await call(`/api/members/${a.member.$id}`, { method: "PATCH", session: alice.session, json: { role: "MEMBER" } })).status).toBe(400);
    expect((await call(`/api/members/${a.member.$id}`, { method: "DELETE", session: alice.session })).status).toBe(400);
  });
});

describe("BUG-33: authentication is checked before request validation", () => {
  it("returns 401 (not a 400 with the schema) for a signed-out POST /api/workspaces", async () => {
    const res = await call("/api/workspaces", { form: new FormData() });
    expect(res.status).toBe(401);
    expect(JSON.stringify(res.body)).not.toContain("name");
  });

  it("returns 401 for every protected endpoint when signed out, even with an invalid body", async () => {
    const paths: Array<[string, string, unknown?]> = [
      ["POST", "/api/tasks", {}],
      ["POST", "/api/comments", {}],
      ["POST", "/api/projects"],
      ["PATCH", "/api/members/x", { role: "nope" }],
      ["POST", "/api/ai/chat", {}],
      ["GET", "/api/tasks"],
      ["GET", "/api/search"],
    ];
    for (const [method, path, json] of paths) {
      const res = await call(path, { method, json });
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });
});
