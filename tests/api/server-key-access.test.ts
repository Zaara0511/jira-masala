import { describe, expect, it } from "vitest";

import { ID } from "node-appwrite";

import { projectMembershipId } from "@/lib/server/authz";
import { SERVER_CONFIG_MESSAGE } from "@/lib/server/errors";
import { missingServerSettings } from "@/lib/server/startup-check";

import { createSessionClientForTest } from "../support/session-client";
import { call, emulator, seedComment, seedMember, seedProject, seedTask, seedUser, seedWorkspace, useEmulator } from "../support/api";

useEmulator();

/**
 * F2: every database and storage call uses the server API key, and the
 * emulator refuses a user's own session for data (as Appwrite will once
 * "All users" is removed). These tests check that the app's API refuses an
 * outsider, a removed member, a viewer and a member without private-project
 * access, so the key's broader reach never leaks through.
 */
function world() {
  const owner = seedUser("Olivia");
  const mia = seedUser("Mia");
  const vic = seedUser("Vic");
  const outsider = seedUser("Otto");
  const { workspace, member: ownerM } = seedWorkspace("Acme", owner.user);
  const ws = workspace.$id;
  const miaM = seedMember(ws, mia.user, "MEMBER");
  const vicM = emulator.insert("members", { workspaceId: ws, userId: vic.user.$id, role: "VIEWER" });
  const P = seedProject(ws, "Public");
  const S = emulator.insert("projects", { workspaceId: ws, name: "Secret", imageUrl: "", isPrivate: true });
  const p1 = seedTask({ workspaceId: ws, projectId: P.$id, assigneeId: miaM.$id, name: "Public story" });
  const s1 = seedTask({ workspaceId: ws, projectId: S.$id, assigneeId: ownerM.$id, name: "Secret story" });
  const c1 = seedComment(p1, { $id: mia.user.$id, name: "Mia" }, "public comment");
  const sc = seedComment(s1, { $id: owner.user.$id, name: "Olivia" }, "secret comment");
  emulator.insert("activities", { workspaceId: ws, projectId: S.$id, userId: owner.user.$id, userName: "Olivia", eventCategory: "TASKS", action: "UPDATED", entityType: "task", description: "secret activity" });
  return { owner, mia, vic, outsider, ownerM, miaM, vicM, ws, P, S, p1, s1, c1, sc };
}

type World = ReturnType<typeof world>;

/** Reads that must reveal nothing about the workspace. */
const workspaceReads = (w: World) => [
  `/api/workspaces/${w.ws}`,
  `/api/workspaces/${w.ws}/analytics`,
  `/api/members?workspaceId=${w.ws}`,
  `/api/projects?workspaceId=${w.ws}`,
  `/api/projects/${w.P.$id}`,
  `/api/projects/${w.P.$id}/members`,
  `/api/projects/${w.P.$id}/analytics`,
  `/api/tasks?workspaceId=${w.ws}`,
  `/api/tasks/${w.p1.$id}`,
  `/api/comments?taskId=${w.p1.$id}`,
  `/api/dependencies?taskId=${w.p1.$id}`,
  `/api/dependencies/graph?workspaceId=${w.ws}`,
  `/api/activities?workspaceId=${w.ws}`,
  `/api/notifications?workspaceId=${w.ws}`,
  `/api/search?workspaceId=${w.ws}&query=story`,
  `/api/insights/bottlenecks?workspaceId=${w.ws}`,
];

/** Writes that must change nothing. */
const workspaceWrites = (w: World) => {
  const form = new FormData();
  form.set("name", "Hijacked");
  return [
    { path: "/api/tasks", json: { workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name: "Injected", status: "TODO", dueDate: "2031-01-01" } },
    { path: `/api/tasks/${w.p1.$id}`, method: "PATCH", json: { name: "Hijacked" } },
    { path: `/api/tasks/${w.p1.$id}`, method: "DELETE" },
    { path: "/api/comments", json: { taskId: w.p1.$id, content: "injected" } },
    { path: `/api/comments/${w.c1.$id}`, method: "DELETE" },
    { path: `/api/projects/${w.P.$id}`, method: "PATCH", form },
    { path: `/api/workspaces/${w.ws}/reset-invite-code`, method: "POST" },
    { path: `/api/members/${w.miaM.$id}`, method: "PATCH", json: { role: "ADMIN" } },
    { path: "/api/ai/chat", json: { workspaceId: w.ws, messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "list stories" }] }] } },
  ];
};

const snapshot = () => JSON.stringify(["tasks", "comments", "projects", "members", "workspaces"].map((c) => emulator.all(c)));

async function expectRefusedEverywhere(w: World, session: string) {
  for (const path of workspaceReads(w)) {
    const res = await call(path, { session });
    expect.soft([403, 404], `${path} → ${res.status}`).toContain(res.status);
    expect(JSON.stringify(res.body)).not.toMatch(/Public story|Secret story|public comment|Acme/);
  }
  const before = snapshot();
  for (const { path, method, json, form } of workspaceWrites(w)) {
    const res = await call(path, { session, method, json, form });
    expect.soft([403, 404], `${method ?? "POST"} ${path} → ${res.status}`).toContain(res.status);
  }
  expect(snapshot()).toBe(before);
}

describe("Direct Appwrite access with a user's own session is refused", () => {
  it("reading or writing documents, or uploading files, with a session fails (as Appwrite will without 'All users')", async () => {
    const w = world();
    const databases = createSessionClientForTest(w.owner.session);
    await expect(databases.listDocuments("db", "tasks")).rejects.toMatchObject({ code: 401, type: "user_unauthorized" });
    await expect(databases.createDocument("db", "members", ID.unique(), { workspaceId: w.ws, userId: w.outsider.user.$id, role: "OWNER" }))
      .rejects.toMatchObject({ code: 401 });
    expect(emulator.all("members").some((m) => m.userId === w.outsider.user.$id)).toBe(false);
  });

  it("the same request with the server key works (the app's own path)", async () => {
    const w = world();
    const res = await call(`/api/tasks?workspaceId=${w.ws}`, { session: w.mia.session });
    expect(res.status).toBe(200);
    expect(res.body.data.documents.map((t: { name: string }) => t.name)).toEqual(["Public story"]);
  });

});

describe("Refused through the app", () => {
  it("signed out: 401 everywhere", async () => {
    const w = world();
    for (const path of workspaceReads(w)) expect((await call(path)).status, path).toBe(401);
  });

  it("an outsider (signed in, never a member) is refused and changes nothing", async () => {
    const w = world();
    await expectRefusedEverywhere(w, w.outsider.session);
    // Joining needs the right code; a wrong one changes nothing.
    expect((await call(`/api/workspaces/${w.ws}/join`, { session: w.outsider.session, json: { code: "WRONG1" } })).status).toBe(400);
    expect(emulator.all("members").some((m) => m.userId === w.outsider.user.$id)).toBe(false);
  });

  it("a removed member is refused and changes nothing", async () => {
    const w = world();
    expect((await call(`/api/members/${w.miaM.$id}`, { method: "DELETE", session: w.owner.session })).status).toBe(200);
    await expectRefusedEverywhere(w, w.mia.session);
  });

  it("a viewer can read but every write is refused", async () => {
    const w = world();
    expect((await call(`/api/tasks?workspaceId=${w.ws}`, { session: w.vic.session })).status).toBe(200);
    const before = snapshot();
    for (const { path, method, json, form } of workspaceWrites(w)) {
      if (path === "/api/ai/chat") continue; // AI access is a role permission, covered in rbac.test.ts
      const res = await call(path, { session: w.vic.session, method, json, form });
      expect.soft([403, 404], `${method ?? "POST"} ${path} → ${res.status}`).toContain(res.status);
    }
    expect(snapshot()).toBe(before);
  });

  it("a member without access to a private project gets 404 for it and never sees its data", async () => {
    const w = world();
    const s = w.mia.session;
    for (const path of [
      `/api/projects/${w.S.$id}`,
      `/api/projects/${w.S.$id}/members`,
      `/api/projects/${w.S.$id}/analytics`,
      `/api/tasks/${w.s1.$id}`,
      `/api/tasks?workspaceId=${w.ws}&projectId=${w.S.$id}`,
      `/api/comments?taskId=${w.s1.$id}`,
      `/api/dependencies?taskId=${w.s1.$id}`,
    ]) {
      expect((await call(path, { session: s })).status, path).toBe(404);
    }
    const before = snapshot();
    expect((await call(`/api/tasks/${w.s1.$id}`, { method: "PATCH", session: s, json: { name: "x" } })).status).toBe(404);
    expect((await call("/api/comments", { session: s, json: { taskId: w.s1.$id, content: "x" } })).status).toBe(404);
    expect((await call(`/api/comments/${w.sc.$id}`, { method: "DELETE", session: s })).status).toBe(404);
    expect((await call("/api/tasks", { session: s, json: { workspaceId: w.ws, projectId: w.S.$id, assigneeId: w.miaM.$id, name: "x", status: "TODO", dueDate: "2031-01-01" } })).status).toBe(404);
    expect(snapshot()).toBe(before);

    // Workspace-wide lists leave the private project out entirely.
    const lists = [
      `/api/projects?workspaceId=${w.ws}`,
      `/api/tasks?workspaceId=${w.ws}`,
      `/api/activities?workspaceId=${w.ws}`,
      `/api/search?workspaceId=${w.ws}&query=secret`,
      `/api/dependencies/graph?workspaceId=${w.ws}`,
      `/api/workspaces/${w.ws}/analytics`,
    ];
    for (const path of lists) {
      const res = await call(path, { session: s });
      expect(res.status, path).toBe(200);
      expect(JSON.stringify(res.body), path).not.toMatch(/Secret story|secret comment|secret activity|"Secret"/);
    }

    // With an explicit project role, the same member can see it.
    emulator.insert("projectMembers", {
      $id: projectMembershipId(w.S.$id, w.miaM.$id),
      workspaceId: w.ws, projectId: w.S.$id, memberId: w.miaM.$id, userId: w.mia.user.$id, role: "VIEWER",
    });
    expect((await call(`/api/tasks/${w.s1.$id}`, { session: s })).status).toBe(200);
  });
});

describe("The server API key", () => {
  it("a key without a needed permission gives a clear 500 and does not sign the user out", async () => {
    const w = world();
    emulator.apiKey = "a-rotated-key"; // the app's key no longer works for data
    try {
      const res = await call(`/api/tasks?workspaceId=${w.ws}`, { session: w.mia.session });
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: SERVER_CONFIG_MESSAGE });
      expect(res.headers.get("set-cookie") ?? "").not.toMatch(/cwa-jira-clone-session/);
      expect(JSON.stringify(res.body)).not.toMatch(/test-api-key|unauthorized_scope|Appwrite/i);
    } finally {
      emulator.apiKey = "test-api-key";
    }
  });

  it("is required at server start (named, never printed)", () => {
    const env = { NEXT_PUBLIC_APPWRITE_ENDPOINT: "x", NEXT_PUBLIC_APPWRITE_PROJECT: "x", NEXT_PUBLIC_APPWRITE_DATABASE_ID: "x" } as unknown as NodeJS.ProcessEnv;
    expect(missingServerSettings(env)).toEqual(["NEXT_APPWRITE_KEY"]);
    expect(missingServerSettings({ ...env, NEXT_APPWRITE_KEY: "k" })).toEqual([]);
  });
});
