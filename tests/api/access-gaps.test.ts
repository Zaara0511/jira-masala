import { describe, expect, it } from "vitest";

import { projectMembershipId } from "@/lib/server/authz";

import { call, emulator, seedComment, seedMember, seedProject, seedTask, seedUser, seedWorkspace, useEmulator } from "../support/api";

useEmulator();

/**
 * Access gaps closed before the server switched to the API key (G1–G7).
 *
 * One workspace: owner (stored ADMIN), member Mia, viewer Vic, and Pat, who
 * has an explicit role on the private project S; public project P.
 */
function world() {
  const owner = seedUser("Olivia");
  const mia = seedUser("Mia");
  const vic = seedUser("Vic");
  const pat = seedUser("Pat");
  const { workspace, member: ownerM } = seedWorkspace("Acme", owner.user);
  const ws = workspace.$id;
  const miaM = seedMember(ws, mia.user, "MEMBER");
  const vicM = emulator.insert("members", { workspaceId: ws, userId: vic.user.$id, role: "VIEWER" });
  const patM = seedMember(ws, pat.user, "MEMBER");
  const P = seedProject(ws, "Public");
  const S = emulator.insert("projects", { workspaceId: ws, name: "Secret", imageUrl: "", isPrivate: true });
  const grant = (project: { $id: string }, m: { $id: string; userId?: unknown }, role: string) =>
    emulator.insert("projectMembers", {
      $id: projectMembershipId(project.$id, m.$id),
      workspaceId: ws, projectId: project.$id, memberId: m.$id, userId: String(m.userId), role,
    });
  const revoke = (project: { $id: string }, m: { $id: string }) =>
    emulator.collection("projectMembers").delete(projectMembershipId(project.$id, m.$id));
  grant(S, patM, "MEMBER");
  const p1 = seedTask({ workspaceId: ws, projectId: P.$id, assigneeId: miaM.$id, name: "Public story" });
  const s1 = seedTask({ workspaceId: ws, projectId: S.$id, assigneeId: patM.$id, name: "Secret story" });
  return { owner, mia, vic, pat, ownerM, miaM, vicM, patM, ws, workspace, P, S, p1, s1, grant, revoke };
}

describe("G1: editing and deleting comments needs access to the comment's project", () => {
  it("someone removed from a private project can no longer edit or delete their comment there", async () => {
    const w = world();
    const comment = seedComment(w.s1, { $id: w.pat.user.$id, name: "Pat" }, "my secret note");
    w.revoke(w.S, w.patM);

    const edit = await call(`/api/comments/${comment.$id}`, { method: "PATCH", session: w.pat.session, json: { content: "changed" } });
    expect(edit.status).toBe(404);
    const del = await call(`/api/comments/${comment.$id}`, { method: "DELETE", session: w.pat.session });
    expect(del.status).toBe(404);
    expect(emulator.all("comments").find((c) => c.$id === comment.$id)?.content).toBe("my secret note");
  });

  it("a member demoted to Viewer cannot rewrite an old comment, but can still delete it", async () => {
    const w = world();
    const comment = seedComment(w.p1, { $id: w.vic.user.$id, name: "Vic" }, "written as a member");

    const edit = await call(`/api/comments/${comment.$id}`, { method: "PATCH", session: w.vic.session, json: { content: "changed" } });
    expect(edit.status).toBe(403);
    const del = await call(`/api/comments/${comment.$id}`, { method: "DELETE", session: w.vic.session });
    expect(del.status).toBe(200);
  });

  it("the author with access can still edit and delete", async () => {
    const w = world();
    const comment = seedComment(w.s1, { $id: w.pat.user.$id, name: "Pat" }, "note");
    const edit = await call(`/api/comments/${comment.$id}`, { method: "PATCH", session: w.pat.session, json: { content: "changed" } });
    expect(edit.status).toBe(200);
    const del = await call(`/api/comments/${comment.$id}`, { method: "DELETE", session: w.pat.session });
    expect(del.status).toBe(200);
  });
});
