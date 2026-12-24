import { beforeEach, describe, expect, it } from "vitest";

import { resetChangeScopeCache } from "@/features/live-updates/server/change-token";
import { projectMembershipId } from "@/lib/server/authz";

import { call, emulator, seedMember, seedProject, seedTask, seedUser, seedWorkspace, useEmulator } from "../support/api";

useEmulator();
beforeEach(() => resetChangeScopeCache());

const tick = () => new Promise((r) => setTimeout(r, 3)); // $updatedAt has millisecond resolution

/** One workspace: owner Olivia, member Mia, viewer Vic; public project P, private project S. */
function world() {
  const owner = seedUser("Olivia");
  const member = seedUser("Mia");
  const viewer = seedUser("Vic");
  const outsider = seedUser("Otto");
  const { workspace, member: ownerM } = seedWorkspace("Acme", owner.user);
  const memberM = seedMember(workspace.$id, member.user, "MEMBER");
  const viewerM = emulator.insert("members", { workspaceId: workspace.$id, userId: viewer.user.$id, role: "VIEWER" });
  const P = seedProject(workspace.$id, "Payments");
  const S = emulator.insert("projects", { workspaceId: workspace.$id, name: "Secret", imageUrl: "", isPrivate: true });
  const p1 = seedTask({ workspaceId: workspace.$id, projectId: P.$id, assigneeId: memberM.$id, name: "Pay story", position: 1000 });
  const p2 = seedTask({ workspaceId: workspace.$id, projectId: P.$id, assigneeId: memberM.$id, name: "Pay story 2", position: 2000 });
  const s1 = seedTask({ workspaceId: workspace.$id, projectId: S.$id, assigneeId: ownerM.$id, name: "Secret story" });
  return { owner, member, viewer, outsider, workspace, ws: workspace.$id, ownerM, memberM, viewerM, P, S, p1, p2, s1 };
}

const tokens = async (session: string, ws: string) => {
  const res = await call(`/api/live?workspaceId=${ws}`, { session });
  return res;
};
const data = async (session: string, ws: string) => (await tokens(session, ws)).body.data as { data: string; inbox: string };

describe("GET /api/live (has anything changed?)", () => {
  it("needs a session (401), membership (403) and a workspace id (400)", async () => {
    const w = world();
    expect((await call(`/api/live?workspaceId=${w.ws}`)).status).toBe(401);
    expect((await tokens(w.outsider.session, w.ws)).status).toBe(403);
    expect((await call("/api/live", { session: w.member.session })).status).toBe(400);
  });

  it("returns short opaque tokens that reveal no IDs and are never cached", async () => {
    const w = world();
    const res = await tokens(w.member.session, w.ws);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const { data: d, inbox } = res.body.data;
    expect(d).toMatch(/^[0-9a-f]{16,64}$/);
    expect(inbox).toMatch(/^[0-9a-f]{16,64}$/);
    const text = JSON.stringify(res.body);
    for (const id of [w.ws, w.P.$id, w.S.$id, w.p1.$id, w.s1.$id, w.memberM.$id]) expect(text).not.toContain(id);
  });

  it("stays the same when nothing changed", async () => {
    const w = world();
    const a = await data(w.member.session, w.ws);
    const b = await data(w.member.session, w.ws);
    expect(b).toEqual(a);
  });

  it("changes when a teammate creates, edits, reorders or deletes a story, or comments", async () => {
    const w = world();
    let before = await data(w.member.session, w.ws);
    const expectChanged = async (what: string) => {
      const after = await data(w.member.session, w.ws);
      expect(after.data, what).not.toBe(before.data);
      before = after;
    };

    await tick();
    const created = await call("/api/tasks", { session: w.owner.session, json: { workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.memberM.$id, name: "New one", status: "TODO", dueDate: "2031-01-01" } });
    expect(created.status).toBe(200);
    await expectChanged("create");

    await tick();
    expect((await call(`/api/tasks/${w.p1.$id}`, { method: "PATCH", session: w.owner.session, json: { name: "Renamed" } })).status).toBe(200);
    await expectChanged("edit");

    // A reorder inside one column writes no activity; the story's own update must still count.
    await tick();
    const reorder = await call("/api/tasks/bulk-update", { session: w.owner.session, json: { tasks: [{ $id: w.p2.$id, status: "TODO", position: 1500 }] } });
    expect(reorder.status).toBe(200);
    await expectChanged("reorder");

    await tick();
    expect((await call("/api/comments", { session: w.owner.session, json: { taskId: w.p1.$id, content: "Looks good" } })).status).toBe(200);
    await expectChanged("comment");

    await tick();
    expect((await call(`/api/tasks/${w.p2.$id}`, { method: "DELETE", session: w.owner.session })).status).toBe(200);
    await expectChanged("delete");
  });

  it("does not reveal changes inside a private project to members who cannot see it", async () => {
    const w = world();
    const memberBefore = await data(w.member.session, w.ws);
    const ownerBefore = await data(w.owner.session, w.ws);
    await tick();
    expect((await call(`/api/tasks/${w.s1.$id}`, { method: "PATCH", session: w.owner.session, json: { name: "Secret renamed" } })).status).toBe(200);
    expect((await data(w.member.session, w.ws)).data).toBe(memberBefore.data);
    expect((await data(w.viewer.session, w.ws)).data).toBeDefined();
    expect((await data(w.owner.session, w.ws)).data).not.toBe(ownerBefore.data);
  });

  it("starts showing a private project's changes once the member is added to it", async () => {
    const w = world();
    const before = await data(w.member.session, w.ws);
    // Granted through the API, as an admin would.
    const grant = await call(`/api/projects/${w.S.$id}/members/${w.memberM.$id}`, { method: "PUT", session: w.owner.session, json: { role: "MEMBER" } });
    expect(grant.status).toBe(200);
    expect(emulator.all("projectMembers").some((pm) => pm.$id === projectMembershipId(w.S.$id, w.memberM.$id))).toBe(true);
    resetChangeScopeCache(); // the scope is cached for a few minutes; the next refresh sees the new access
    const after = await data(w.member.session, w.ws);
    expect(after.data).not.toBe(before.data);
    await tick();
    expect((await call(`/api/tasks/${w.s1.$id}`, { method: "PATCH", session: w.owner.session, json: { name: "Now visible" } })).status).toBe(200);
    expect((await data(w.member.session, w.ws)).data).not.toBe(after.data);
  });

  it("refuses at once someone removed from the workspace, even with a cached scope", async () => {
    const w = world();
    expect((await tokens(w.member.session, w.ws)).status).toBe(200);
    emulator.collection("members").delete(w.memberM.$id);
    expect((await tokens(w.member.session, w.ws)).status).toBe(403);
  });

  it("changes when the caller's role changes, so permission-dependent buttons refresh", async () => {
    const w = world();
    const before = await data(w.member.session, w.ws);
    emulator.collection("members").get(w.memberM.$id)!.role = "VIEWER";
    expect((await data(w.member.session, w.ws)).data).not.toBe(before.data);
  });

  it("has a separate inbox token that changes only for the notification's recipient", async () => {
    const w = world();
    const mia = await data(w.member.session, w.ws);
    const vic = await data(w.viewer.session, w.ws);
    await tick();
    emulator.insert("notifications", {
      recipientId: w.member.user.$id, workspaceId: w.ws, actorId: w.owner.user.$id, actorName: "Olivia",
      type: "TASK_ASSIGNED", title: "Assigned", message: "You were assigned", entityType: "task", entityId: w.p1.$id, entityName: "Pay story", isRead: false,
    });
    const mia2 = await data(w.member.session, w.ws);
    expect(mia2.inbox).not.toBe(mia.inbox);
    expect(mia2.data).toBe(mia.data);
    expect((await data(w.viewer.session, w.ws)).inbox).toBe(vic.inbox);
  });

  it("keeps each check small: at most 4 database requests once the scope is cached", async () => {
    const w = world();
    await data(w.member.session, w.ws); // fills the scope cache
    emulator.log = [];
    await data(w.member.session, w.ws);
    const dbRequests = emulator.log.filter((l) => l.path.startsWith("/databases/"));
    expect(dbRequests.length).toBeLessThanOrEqual(4);
    expect(dbRequests.every((l) => l.method === "GET")).toBe(true);
  });

  it("an owner's or admin's check costs at most 4 database requests even with nothing cached", async () => {
    const w = world();
    emulator.log = [];
    await data(w.owner.session, w.ws);
    expect(emulator.log.filter((l) => l.path.startsWith("/databases/")).length).toBeLessThanOrEqual(4);
  });

  it("works when the workspace has no activity, stories or notifications yet", async () => {
    const owner = seedUser("Nina");
    const { workspace } = seedWorkspace("Empty", owner.user);
    const res = await tokens(owner.session, workspace.$id);
    expect(res.status).toBe(200);
    expect(res.body.data.data).toMatch(/^[0-9a-f]+$/);
  });
});
