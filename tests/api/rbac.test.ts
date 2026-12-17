import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Client, Databases } from "node-appwrite";

import { projectMembershipId } from "@/lib/server/authz";
import { planRbacMigration, applyRbacMigration } from "../../scripts/rbac-migration";

import { EmulatorError } from "../emulator/appwrite-emulator";
import { createSessionClientForTest } from "../support/session-client";
import { call, emulator, seedComment, seedMember, seedProject, seedTask, seedUser, seedWorkspace, useEmulator } from "../support/api";

useEmulator();

/**
 * One workspace with every role:
 *   owner (creator, stored ADMIN), admin, member, viewer;
 *   projects P (public), Q (public) and S (private).
 */
function world() {
  const owner = seedUser("Olivia");
  const admin = seedUser("Adam");
  const member = seedUser("Mia");
  const viewer = seedUser("Vic");
  const { workspace, member: ownerM } = seedWorkspace("Acme", owner.user);
  const adminM = seedMember(workspace.$id, admin.user, "ADMIN");
  const memberM = seedMember(workspace.$id, member.user, "MEMBER");
  const viewerM = emulator.insert("members", { workspaceId: workspace.$id, userId: viewer.user.$id, role: "VIEWER" });
  const P = seedProject(workspace.$id, "Payments");
  const Q = seedProject(workspace.$id, "Quality");
  const S = emulator.insert("projects", { workspaceId: workspace.$id, name: "Secret", imageUrl: "", isPrivate: true });
  const base = { workspaceId: workspace.$id, assigneeId: memberM.$id };
  const p1 = seedTask({ ...base, projectId: P.$id, name: "Pay story" });
  const q1 = seedTask({ ...base, projectId: Q.$id, name: "QA story" });
  const s1 = seedTask({ ...base, assigneeId: ownerM.$id, projectId: S.$id, name: "Secret story" });
  const ws = workspace.$id;
  return { owner, admin, member, viewer, ownerM, adminM, memberM, viewerM, workspace, ws, P, Q, S, p1, q1, s1 };
}

/** Give a member an explicit project role (as the API would store it). */
function grant(w: ReturnType<typeof world>, project: { $id: string }, m: { $id: string; userId?: unknown }, role: string) {
  emulator.insert("projectMembers", {
    $id: projectMembershipId(project.$id, m.$id),
    workspaceId: w.ws,
    projectId: project.$id,
    memberId: m.$id,
    userId: String(m.userId),
    role,
  });
}

const storyBody = (w: ReturnType<typeof world>, projectId: string) => ({
  workspaceId: w.ws,
  projectId,
  assigneeId: w.memberM.$id,
  name: "New",
  status: "TODO",
  dueDate: "2031-01-01",
});

describe("Workspace Viewer: read-only", () => {
  it("can read stories, projects and insights", async () => {
    const w = world();
    const s = w.viewer.session;
    expect((await call(`/api/tasks?workspaceId=${w.ws}&limit=10`, { session: s })).status).toBe(200);
    expect((await call(`/api/tasks/${w.p1.$id}`, { session: s })).status).toBe(200);
    expect((await call(`/api/projects/${w.P.$id}`, { session: s })).status).toBe(200);
    expect((await call(`/api/insights/bottlenecks?workspaceId=${w.ws}`, { session: s })).status).toBe(200);
  });

  it("is refused every write, the AI assistant and handover briefs (403)", async () => {
    const w = world();
    const s = w.viewer.session;
    const form = new FormData();
    form.set("name", "X");
    form.set("workspaceId", w.ws);
    const attempts = [
      await call("/api/tasks", { session: s, json: storyBody(w, w.P.$id) }),
      await call(`/api/tasks/${w.p1.$id}`, { method: "PATCH", session: s, json: { name: "Hacked" } }),
      await call(`/api/tasks/${w.p1.$id}`, { method: "PATCH", session: s, json: { status: "DONE" } }),
      await call(`/api/tasks/${w.p1.$id}`, { method: "DELETE", session: s }),
      await call("/api/tasks/bulk-update", { session: s, json: { tasks: [{ $id: w.p1.$id, status: "DONE", position: 1000 }] } }),
      await call("/api/comments", { session: s, json: { taskId: w.p1.$id, content: "hi" } }),
      await call("/api/dependencies", { session: s, json: { blockerId: w.q1.$id, blockedId: w.p1.$id } }),
      await call("/api/projects", { session: s, form }),
      await call(`/api/insights/handover?workspaceId=${w.ws}&memberId=${w.memberM.$id}`, { session: s }),
      await call("/api/ai/chat", { session: s, json: { workspaceId: w.ws, messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "hi" }] }] } }),
    ];
    expect(attempts.map((r) => r.status)).toEqual(Array(attempts.length).fill(403));
    expect(emulator.all("tasks").find((t) => t.$id === w.p1.$id)?.name).toBe("Pay story");
  });
});

describe("Workspace Member", () => {
  it("creates and edits stories, comments and links dependencies", async () => {
    const w = world();
    const s = w.member.session;
    expect((await call("/api/tasks", { session: s, json: storyBody(w, w.P.$id) })).status).toBe(200);
    expect((await call(`/api/tasks/${w.p1.$id}`, { method: "PATCH", session: s, json: { name: "Renamed", priority: "HIGH", weight: 5 } })).status).toBe(200);
    expect((await call("/api/comments", { session: s, json: { taskId: w.p1.$id, content: "ok" } })).status).toBe(200);
    expect((await call("/api/dependencies", { session: s, json: { blockerId: w.q1.$id, blockedId: w.p1.$id } })).status).toBe(200);
  });

  it("cannot delete stories or projects, edit project settings, or manage people (403)", async () => {
    const w = world();
    const s = w.member.session;
    const form = new FormData();
    form.set("name", "Renamed");
    expect((await call(`/api/tasks/${w.p1.$id}`, { method: "DELETE", session: s })).status).toBe(403);
    expect((await call(`/api/projects/${w.P.$id}`, { method: "DELETE", session: s })).status).toBe(403);
    expect((await call(`/api/projects/${w.P.$id}`, { method: "PATCH", session: s, form })).status).toBe(403);
    expect((await call(`/api/members/${w.viewerM.$id}`, { method: "PATCH", session: s, json: { role: "MEMBER" } })).status).toBe(403);
    expect((await call(`/api/projects/${w.P.$id}/members/${w.viewerM.$id}`, { method: "PUT", session: s, json: { role: "MEMBER" } })).status).toBe(403);
    expect((await call(`/api/members/${w.viewerM.$id}`, { method: "DELETE", session: s })).status).toBe(403);
    expect(emulator.all("tasks").some((t) => t.$id === w.p1.$id)).toBe(true);
  });
});

describe("Project roles override the workspace default, per project", () => {
  it("a member who is Project Admin on P manages P only, and gains no workspace powers", async () => {
    const w = world();
    grant(w, w.P, w.memberM, "ADMIN");
    const s = w.member.session;
    const form = new FormData();
    form.set("name", "Payments v2");
    expect((await call(`/api/projects/${w.P.$id}`, { method: "PATCH", session: s, form })).status).toBe(200);
    expect((await call(`/api/tasks/${w.p1.$id}`, { method: "DELETE", session: s })).status).toBe(200);
    expect((await call(`/api/projects/${w.P.$id}/members/${w.viewerM.$id}`, { method: "PUT", session: s, json: { role: "MEMBER" } })).status).toBe(200);
    // Not in Q.
    expect((await call(`/api/tasks/${w.q1.$id}`, { method: "DELETE", session: s })).status).toBe(403);
    // No workspace powers: cannot delete the project, change workspace roles or touch the owner.
    expect((await call(`/api/projects/${w.P.$id}`, { method: "DELETE", session: s })).status).toBe(403);
    expect((await call(`/api/members/${w.ownerM.$id}`, { method: "PATCH", session: s, json: { role: "MEMBER" } })).status).toBe(403);
    expect((await call(`/api/members/${w.viewerM.$id}`, { method: "PATCH", session: s, json: { role: "ADMIN" } })).status).toBe(403);
  });

  it("a viewer raised to Project Member on P can create stories in P but not in Q", async () => {
    const w = world();
    grant(w, w.P, w.viewerM, "MEMBER");
    expect((await call("/api/tasks", { session: w.viewer.session, json: storyBody(w, w.P.$id) })).status).toBe(200);
    expect((await call("/api/tasks", { session: w.viewer.session, json: storyBody(w, w.Q.$id) })).status).toBe(403);
  });

  it("a member lowered to Project Viewer on P cannot edit there but still can in Q", async () => {
    const w = world();
    grant(w, w.P, w.memberM, "VIEWER");
    expect((await call(`/api/tasks/${w.p1.$id}`, { method: "PATCH", session: w.member.session, json: { name: "x" } })).status).toBe(403);
    expect((await call(`/api/tasks/${w.q1.$id}`, { method: "PATCH", session: w.member.session, json: { name: "x" } })).status).toBe(200);
  });

  it("workspace owners/admins cannot be given a project role; strangers cannot be targeted", async () => {
    const w = world();
    const other = seedWorkspace("Other", seedUser("Zed").user);
    expect((await call(`/api/projects/${w.P.$id}/members/${w.adminM.$id}`, { method: "PUT", session: w.owner.session, json: { role: "VIEWER" } })).status).toBe(400);
    expect((await call(`/api/projects/${w.P.$id}/members/${other.member.$id}`, { method: "PUT", session: w.owner.session, json: { role: "MEMBER" } })).status).toBe(404);
  });

  it("the project members list explains where each role comes from", async () => {
    const w = world();
    grant(w, w.P, w.viewerM, "MEMBER");
    const res = await call(`/api/projects/${w.P.$id}/members`, { session: w.owner.session });
    const bySource = Object.fromEntries(res.body.data.members.map((m: { name: string; source: string; role: string }) => [m.name, `${m.source}:${m.role}`]));
    expect(bySource).toMatchObject({ Olivia: "workspace-admin:ADMIN", Adam: "workspace-admin:ADMIN", Mia: "workspace:MEMBER", Vic: "project:MEMBER" });
  });
});

describe("Private projects", () => {
  it("are invisible to members without a project role: lists, search, analytics, direct IDs", async () => {
    const w = world();
    const s = w.member.session;
    expect((await call(`/api/projects/${w.S.$id}`, { session: s })).status).toBe(404);
    expect((await call(`/api/tasks/${w.s1.$id}`, { session: s })).status).toBe(404);
    expect((await call(`/api/comments?taskId=${w.s1.$id}`, { session: s })).status).toBe(404);
    expect((await call(`/api/tasks?workspaceId=${w.ws}&projectId=${w.S.$id}&limit=10`, { session: s })).status).toBe(404);
    const projects = await call(`/api/projects?workspaceId=${w.ws}`, { session: s });
    expect(projects.body.data.documents.map((p: { name: string }) => p.name)).not.toContain("Secret");
    const tasks = await call(`/api/tasks?workspaceId=${w.ws}&limit=50`, { session: s });
    expect(tasks.body.data.documents.map((t: { name: string }) => t.name)).not.toContain("Secret story");
    expect(tasks.body.data.total).toBe(2);
    const search = await call(`/api/search?workspaceId=${w.ws}&query=Secret`, { session: s });
    expect(JSON.stringify(search.body)).not.toContain("Secret");
    const analytics = await call(`/api/workspaces/${w.ws}/analytics`, { session: s });
    expect(analytics.body.data.taskCount).toBe(2);
  });

  it("are visible to workspace admins and to people given a project role", async () => {
    const w = world();
    expect((await call(`/api/projects/${w.S.$id}`, { session: w.admin.session })).status).toBe(200);
    grant(w, w.S, w.viewerM, "VIEWER");
    expect((await call(`/api/tasks/${w.s1.$id}`, { session: w.viewer.session })).status).toBe(200);
    expect((await call(`/api/tasks/${w.s1.$id}`, { method: "PATCH", session: w.viewer.session, json: { name: "x" } })).status).toBe(403);
  });

  it("a blocker in a private project is not revealed, but the story still counts as blocked", async () => {
    const w = world();
    // The owner (who sees S) links: Secret story blocks Pay story.
    expect((await call("/api/dependencies", { session: w.owner.session, json: { blockerId: w.s1.$id, blockedId: w.p1.$id } })).status).toBe(200);
    const res = await call(`/api/dependencies?taskId=${w.p1.$id}`, { session: w.member.session });
    expect(res.body.data).toMatchObject({ isBlocked: true, blockedBy: [], hiddenOpenBlockers: 1 });
    expect(JSON.stringify(res.body)).not.toContain("Secret story");
    // The member cannot link to it either.
    const link = await call("/api/dependencies", { session: w.member.session, json: { blockerId: w.s1.$id, blockedId: w.q1.$id } });
    expect(link.status).toBe(400);
  });

  it("a story cannot be assigned to someone who cannot see the private project", async () => {
    const w = world();
    const res = await call("/api/tasks", { session: w.owner.session, json: { ...storyBody(w, w.S.$id), assigneeId: w.memberM.$id } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("The assignee does not have access to this project");
  });

  it("the project can be made private and public again by a project admin only", async () => {
    const w = world();
    const form = new FormData();
    form.set("isPrivate", "true");
    expect((await call(`/api/projects/${w.P.$id}`, { method: "PATCH", session: w.member.session, form })).status).toBe(403);
    expect((await call(`/api/projects/${w.P.$id}`, { method: "PATCH", session: w.owner.session, form })).status).toBe(200);
    expect((await call(`/api/projects/${w.P.$id}`, { session: w.member.session })).status).toBe(404);
  });
});

describe("Owner protection and role changes", () => {
  it("an admin cannot change, remove or create owners", async () => {
    const w = world();
    const s = w.admin.session;
    expect((await call(`/api/members/${w.ownerM.$id}`, { method: "PATCH", session: s, json: { role: "MEMBER" } })).status).toBe(403);
    expect((await call(`/api/members/${w.ownerM.$id}`, { method: "DELETE", session: s })).status).toBe(403);
    expect((await call(`/api/members/${w.memberM.$id}`, { method: "PATCH", session: s, json: { role: "OWNER" } })).status).toBe(403);
    expect((await call(`/api/workspaces/${w.ws}`, { method: "DELETE", session: s })).status).toBe(403);
    // ...but manages everyone else.
    expect((await call(`/api/members/${w.viewerM.$id}`, { method: "PATCH", session: s, json: { role: "MEMBER" } })).status).toBe(200);
  });

  it("nobody can promote themselves", async () => {
    const w = world();
    expect((await call(`/api/members/${w.adminM.$id}`, { method: "PATCH", session: w.admin.session, json: { role: "OWNER" } })).status).toBe(403);
    expect((await call(`/api/members/${w.memberM.$id}`, { method: "PATCH", session: w.member.session, json: { role: "ADMIN" } })).status).toBe(403);
    expect(emulator.all("members").find((m) => m.$id === w.memberM.$id)?.role).toBe("MEMBER");
  });

  it("the last owner cannot be demoted, removed or leave", async () => {
    const w = world();
    const s = w.owner.session;
    expect((await call(`/api/members/${w.ownerM.$id}`, { method: "PATCH", session: s, json: { role: "ADMIN" } })).status).toBe(400);
    const leave = await call(`/api/members/${w.ownerM.$id}`, { method: "DELETE", session: s });
    expect(leave.status).toBe(400);
    expect(leave.body.error).toMatch(/only owner/i);
  });

  it("making a second owner keeps the creator an owner, after which the creator may step down", async () => {
    const w = world();
    const s = w.owner.session;
    expect((await call(`/api/members/${w.adminM.$id}`, { method: "PATCH", session: s, json: { role: "OWNER" } })).status).toBe(200);
    const roles = Object.fromEntries(emulator.all("members").map((m) => [m.$id, m.role]));
    expect(roles[w.ownerM.$id]).toBe("OWNER"); // stored explicitly, not silently demoted
    expect(roles[w.adminM.$id]).toBe("OWNER");
    expect((await call(`/api/members/${w.ownerM.$id}`, { method: "PATCH", session: s, json: { role: "ADMIN" } })).status).toBe(200);
    const me = await call(`/api/members/me?workspaceId=${w.ws}`, { session: s });
    expect(me.body.data.role).toBe("ADMIN");
  });

  it("a role the Appwrite schema cannot store yet gives a clear 409", async () => {
    const w = world();
    emulator.faults.push((method, path) =>
      method === "PATCH" && path.includes("/collections/members/documents/")
        ? new EmulatorError(400, "document_invalid_structure", 'Invalid document structure: Attribute "role" has invalid format.')
        : null,
    );
    const res = await call(`/api/members/${w.memberM.$id}`, { method: "PATCH", session: w.owner.session, json: { role: "VIEWER" } });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/not available on this server yet/);
  });
});

describe("Revocation takes effect on the next request (no cached permissions)", () => {
  it("a removed member's existing session can no longer read or write", async () => {
    const w = world();
    expect((await call(`/api/tasks/${w.p1.$id}`, { session: w.member.session })).status).toBe(200);
    expect((await call(`/api/members/${w.memberM.$id}`, { method: "DELETE", session: w.admin.session })).status).toBe(200);
    expect((await call(`/api/tasks/${w.p1.$id}`, { session: w.member.session })).status).toBe(403);
    expect((await call(`/api/tasks/${w.p1.$id}`, { method: "PATCH", session: w.member.session, json: { name: "x" } })).status).toBe(403);
    expect((await call("/api/ai/chat", { session: w.member.session, json: { workspaceId: w.ws, messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "hi" }] }] } })).status).toBe(403);
  });

  it("a member demoted to viewer loses write access immediately", async () => {
    const w = world();
    expect((await call(`/api/members/${w.memberM.$id}`, { method: "PATCH", session: w.admin.session, json: { role: "VIEWER" } })).status).toBe(200);
    expect((await call(`/api/tasks/${w.p1.$id}`, { method: "PATCH", session: w.member.session, json: { name: "x" } })).status).toBe(403);
  });

  it("removing a member also removes their project roles", async () => {
    const w = world();
    grant(w, w.P, w.memberM, "ADMIN");
    await call(`/api/members/${w.memberM.$id}`, { method: "DELETE", session: w.admin.session });
    expect(emulator.all("projectMembers")).toHaveLength(0);
  });
});

describe("Isolation and direct API manipulation", () => {
  it("another workspace's IDs never work (403 for workspace-scoped, 404 where existence is hidden)", async () => {
    const w = world();
    const outsider = seedUser("Eve");
    seedWorkspace("Eve's", outsider.user);
    const s = outsider.session;
    expect((await call(`/api/tasks/${w.p1.$id}`, { session: s })).status).toBe(403);
    expect((await call(`/api/projects/${w.P.$id}`, { session: s })).status).toBe(403);
    expect((await call(`/api/projects/${w.P.$id}/members`, { session: s })).status).toBe(403);
    expect((await call(`/api/tasks/${w.p1.$id}`, { method: "PATCH", session: s, json: { name: "x" } })).status).toBe(403);
    expect((await call(`/api/workspaces/${w.ws}/info`, { session: s })).status).toBe(404);
  });

  it("the workspace info endpoint needs membership or the current invite code", async () => {
    const w = world();
    const visitor = seedUser("Guest");
    expect((await call(`/api/workspaces/${w.ws}/info`, { session: visitor.session })).status).toBe(404);
    expect((await call(`/api/workspaces/${w.ws}/info?inviteCode=WRONG`, { session: visitor.session })).status).toBe(404);
    expect((await call(`/api/workspaces/${w.ws}/info?inviteCode=ABC123`, { session: visitor.session })).status).toBe(200);
  });

  it("only people who may invite see the invite code", async () => {
    const w = world();
    expect((await call(`/api/workspaces/${w.ws}`, { session: w.member.session })).body.data.inviteCode).toBe("");
    expect((await call(`/api/workspaces/${w.ws}`, { session: w.admin.session })).body.data.inviteCode).toBe("ABC123");
  });

  it("comment moderation: project admins can delete others' comments; members cannot", async () => {
    const w = world();
    const c = seedComment(w.p1, { $id: w.member.user.$id, name: "Mia" }, "mine");
    expect((await call(`/api/comments/${c.$id}`, { method: "DELETE", session: w.viewer.session })).status).toBe(403);
    expect((await call(`/api/comments/${c.$id}`, { method: "DELETE", session: w.admin.session })).status).toBe(200);
  });
});

describe("AI tools enforce the same permissions at execution time", () => {
  beforeAll(() => {
    process.env.AI_PROVIDER = "mock";
    process.env.ALLOW_MOCK_AI = "1";
  });
  afterAll(() => {
    delete process.env.AI_PROVIDER;
    delete process.env.ALLOW_MOCK_AI;
  });

  const tools = async (session: string, userId: string, workspaceId: string) => {
    const { getAITools } = await import("@/features/ai/server/tools");
    const t = getAITools(createSessionClientForTest(session), { $id: userId, name: "x" }, "UTC", { workspaceId });
    return (name: keyof typeof t, input: unknown) =>
      (t[name] as unknown as { execute: (i: unknown, o: unknown) => Promise<unknown> }).execute(input, { toolCallId: "t", messages: [] });
  };

  it("never return private-project stories to someone who cannot see them", async () => {
    const w = world();
    const run = await tools(w.member.session, w.member.user.$id, w.ws);
    const all = (await run("getTasks", { workspaceId: w.ws })) as Array<{ name: string }>;
    expect(all.map((t) => t.name).sort()).toEqual(["Pay story", "QA story"]);
    expect(await run("getTasks", { workspaceId: w.ws, projectId: w.S.$id })).toEqual({ error: "Project not found in this workspace." });
    const projects = (await run("getProjects", { workspaceId: w.ws })) as Array<{ name: string }>;
    expect(projects.map((p) => p.name)).not.toContain("Secret");
    expect(await run("explainChangeImpact", { taskId: w.s1.$id, estimate: 5 })).toEqual({ error: "Story not found." });
    expect(await run("getProjectHealth", { workspaceId: w.ws, projectId: w.S.$id })).toEqual({ error: "Project not found in this workspace." });
  });

  it("refuse a workspace other than the conversation's, even one the user belongs to", async () => {
    const w = world();
    const second = seedWorkspace("Second", w.member.user);
    const run = await tools(w.member.session, w.member.user.$id, w.ws);
    expect(await run("getTasks", { workspaceId: second.workspace.$id })).toEqual({
      error: "This conversation is about another workspace. Open that workspace to ask about it.",
    });
  });

  it("stop working the moment the user is removed (checked per call, not per chat)", async () => {
    const w = world();
    const run = await tools(w.member.session, w.member.user.$id, w.ws);
    expect(Array.isArray(await run("getTasks", { workspaceId: w.ws }))).toBe(true);
    await call(`/api/members/${w.memberM.$id}`, { method: "DELETE", session: w.admin.session });
    expect(await run("getTasks", { workspaceId: w.ws })).toEqual({ error: "You are not a member of this workspace" });
  });

  it("a viewer's tool calls are refused", async () => {
    const w = world();
    const run = await tools(w.viewer.session, w.viewer.user.$id, w.ws);
    expect(await run("getTasks", { workspaceId: w.ws })).toEqual({ error: "Your role does not allow this." });
  });

  it("a story update proposed by the AI still goes through the permission-checked API", async () => {
    const w = world();
    grant(w, w.P, w.memberM, "VIEWER");
    // The AI can only propose; applying is a normal PATCH, refused here.
    expect((await call(`/api/tasks/${w.p1.$id}`, { method: "PATCH", session: w.member.session, json: { status: "IN_REVIEW" } })).status).toBe(403);
  });
});

describe("RBAC migration", () => {
  const ids = { databaseId: "db", workspacesId: "workspaces", membersId: "members", projectsId: "projects", projectMembersId: "projectMembers" };
  const admin = () => {
    // The migration runs with the server API key.
    return new Databases(new Client().setEndpoint("http://appwrite.test/v1").setProject("test-project").setKey("test-api-key"));
  };

  it("stores OWNER for creators only, reports problems, and is idempotent", async () => {
    const w = world();
    const orphanOwnerless = seedWorkspace("Ownerless", seedUser("Gone").user);
    emulator.collection("members").get(orphanOwnerless.member.$id)!.userId = "someone-else"; // creator left; remaining admin
    emulator.insert("members", { workspaceId: w.ws, userId: "weird", role: "SUPERUSER" });
    emulator.insert("projectMembers", { workspaceId: w.ws, projectId: "missing", memberId: w.memberM.$id, userId: "x", role: "ADMIN" });

    const plan = await planRbacMigration(admin(), ids);
    expect(plan.steps).toEqual([expect.objectContaining({ kind: "STORE_OWNER", memberId: w.ownerM.$id })]);
    expect(plan.issues.map((i) => i.kind).sort()).toEqual(["NO_OWNER", "ORPHAN_PROJECT_ROLE", "UNKNOWN_ROLE"]);

    await applyRbacMigration(admin(), ids, plan);
    expect(emulator.all("members").find((m) => m.$id === w.ownerM.$id)?.role).toBe("OWNER");
    expect(emulator.all("members").find((m) => m.$id === w.adminM.$id)?.role).toBe("ADMIN"); // nobody else elevated

    const again = await planRbacMigration(admin(), ids);
    expect(again.steps).toEqual([]);
  });

  it("promotes an admin in an ownerless workspace only with the explicit flag", async () => {
    const ws = seedWorkspace("Ownerless", seedUser("Gone").user);
    emulator.collection("members").get(ws.member.$id)!.userId = "someone-else";
    expect((await planRbacMigration(admin(), ids)).steps).toEqual([]);
    const flagged = await planRbacMigration(admin(), ids, { promoteOldestAdmin: true });
    expect(flagged.steps).toEqual([expect.objectContaining({ kind: "PROMOTE_ADMIN", memberId: ws.member.$id })]);
  });

  it("existing users keep working after migration (owner still has full access)", async () => {
    const w = world();
    await applyRbacMigration(admin(), ids, await planRbacMigration(admin(), ids));
    expect((await call(`/api/members/me?workspaceId=${w.ws}`, { session: w.owner.session })).body.data.role).toBe("OWNER");
    expect((await call(`/api/tasks/${w.p1.$id}`, { method: "PATCH", session: w.member.session, json: { name: "still works" } })).status).toBe(200);
  });
});
