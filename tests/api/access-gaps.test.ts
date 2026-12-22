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

describe("G2: notifications follow current access", () => {
  const notify = (w: ReturnType<typeof world>, recipientId: string, projectId: string | null, title: string) =>
    emulator.insert("notifications", {
      recipientId, workspaceId: w.ws, actorId: w.owner.user.$id, actorName: "Olivia",
      ...(projectId ? { projectId } : {}),
      type: "TASK_ASSIGNED", title, message: title, entityType: "task", entityId: "x", entityName: title, isRead: false,
    });

  it("hides notifications from a private project the recipient lost access to, keeps the rest", async () => {
    const w = world();
    notify(w, w.pat.user.$id, w.S.$id, "secret project note");
    notify(w, w.pat.user.$id, w.P.$id, "public project note");
    notify(w, w.pat.user.$id, null, "workspace note");

    const before = await call(`/api/notifications?workspaceId=${w.ws}`, { session: w.pat.session });
    expect(before.body.data.documents.map((n: { title: string }) => n.title).sort()).toEqual(["public project note", "secret project note", "workspace note"]);

    w.revoke(w.S, w.patM);
    const after = await call(`/api/notifications?workspaceId=${w.ws}`, { session: w.pat.session });
    expect(after.status).toBe(200);
    expect(after.body.data.documents.map((n: { title: string }) => n.title).sort()).toEqual(["public project note", "workspace note"]);
    expect(after.body.data.total).toBe(2);
  });

  it("a removed member cannot list or mark notifications in that workspace", async () => {
    const w = world();
    const n = notify(w, w.mia.user.$id, w.P.$id, "hello");
    emulator.collection("members").delete(w.miaM.$id);

    expect((await call(`/api/notifications?workspaceId=${w.ws}`, { session: w.mia.session })).status).toBe(403);
    expect((await call(`/api/notifications/${n.$id}/read`, { method: "POST", session: w.mia.session })).status).toBe(403);
    expect((await call(`/api/notifications/read-all`, { method: "POST", session: w.mia.session, json: { workspaceId: w.ws } })).status).toBe(403);
    expect(emulator.all("notifications")[0].isRead).toBe(false);
  });

  it("stays exact with more than 100 visible projects (query values are chunked)", async () => {
    const w = world();
    const many = Array.from({ length: 130 }, (_, i) => seedProject(w.ws, `P${i}`));
    notify(w, w.mia.user.$id, many[125].$id, "late project");
    notify(w, w.mia.user.$id, w.S.$id, "secret");
    const res = await call(`/api/notifications?workspaceId=${w.ws}`, { session: w.mia.session });
    expect(res.status).toBe(200);
    expect(res.body.data.documents.map((n: { title: string }) => n.title)).toEqual(["late project"]);
  });
});

describe("G3: images", () => {
  const url = (id: string) => `http://appwrite.test/v1/storage/buckets/images/files/${id}/view?project=test-project`;
  const addFile = (id: string) =>
    emulator.files.set(id, { $id: id, bucketId: "images", name: "icon.png", mimeType: "image/png", sizeOriginal: 64, bytes: new Uint8Array(64) });
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.append(k, v);
    return f;
  };

  it("refuses another workspace's icon URL on create and on update", async () => {
    const w = world();
    const other = seedUser("Eve");
    const { workspace: theirs } = seedWorkspace("Theirs", other.user);
    addFile("their-icon");
    emulator.collection("workspaces").get(theirs.$id)!.imageUrl = url("their-icon");

    const create = await call("/api/projects", { session: w.owner.session, form: form({ name: "Copycat", workspaceId: w.ws, image: url("their-icon") }) });
    expect(create.status).toBe(400);
    const update = await call(`/api/projects/${w.P.$id}`, { method: "PATCH", session: w.owner.session, form: form({ image: url("their-icon") }) });
    expect(update.status).toBe(400);
    const ws = await call(`/api/workspaces/${w.ws}`, { method: "PATCH", session: w.owner.session, form: form({ image: url("their-icon") }) });
    expect(ws.status).toBe(400);
    expect(emulator.files.has("their-icon")).toBe(true);
  });

  it("deleting a project keeps an icon file that another project or workspace still uses", async () => {
    const w = world();
    addFile("shared");
    const other = seedUser("Eve");
    const { workspace: theirs } = seedWorkspace("Theirs", other.user);
    emulator.collection("workspaces").get(theirs.$id)!.imageUrl = url("shared");
    const P2 = seedProject(w.ws, "Second");
    emulator.collection("projects").get(w.P.$id)!.imageUrl = url("shared");
    emulator.collection("projects").get(P2.$id)!.imageUrl = url("shared");

    expect((await call(`/api/projects/${w.P.$id}`, { method: "DELETE", session: w.owner.session })).status).toBe(200);
    expect(emulator.files.has("shared")).toBe(true);
    expect((await call(`/api/projects/${P2.$id}`, { method: "DELETE", session: w.owner.session })).status).toBe(200);
    expect(emulator.files.has("shared")).toBe(true); // still the other workspace's icon

    emulator.collection("workspaces").get(theirs.$id)!.imageUrl = "";
    const P3 = seedProject(w.ws, "Third");
    emulator.collection("projects").get(P3.$id)!.imageUrl = url("shared");
    expect((await call(`/api/projects/${P3.$id}`, { method: "DELETE", session: w.owner.session })).status).toBe(200);
    expect(emulator.files.has("shared")).toBe(false); // last user gone: the file is removed
  });
});

describe("G4: activity without a project", () => {
  it("a reorder is recorded against its project, so a private reorder stays private", async () => {
    const w = world();
    const s2 = seedTask({ workspaceId: w.ws, projectId: w.S.$id, assigneeId: w.patM.$id, name: "Second secret", position: 2000 });
    const res = await call("/api/tasks/bulk-update", {
      session: w.pat.session,
      json: { tasks: [{ $id: w.s1.$id, status: "TODO", position: 3000 }, { $id: s2.$id, status: "TODO", position: 1000 }] },
    });
    expect(res.status).toBe(200);
    const reorder = emulator.all("activities").find((a) => String(a.description).startsWith("Reordered"));
    expect(reorder).toMatchObject({ projectId: w.S.$id, description: "Reordered 2 task(s)" });

    const asMia = await call(`/api/activities?workspaceId=${w.ws}`, { session: w.mia.session });
    expect(asMia.status).toBe(200);
    expect(asMia.body.data.documents.some((a: { description?: string }) => a.description?.startsWith("Reordered"))).toBe(false);
  });
});

describe("G5: activity of deleted and hidden projects", () => {
  const act = (w: ReturnType<typeof world>, projectId: string | null, description: string) =>
    emulator.insert("activities", {
      workspaceId: w.ws, ...(projectId ? { projectId } : {}),
      userId: w.owner.user.$id, userName: "Olivia", eventCategory: "TASKS", action: "UPDATED", entityType: "task", description,
    });
  const list = async (session: string, w: ReturnType<typeof world>, extra = "") => {
    const res = await call(`/api/activities?workspaceId=${w.ws}${extra}`, { session });
    expect(res.status).toBe(200);
    return res.body.data as { total: number; documents: Array<{ description: string }> };
  };

  it("after a private project is deleted, its history is shown only to owners and admins", async () => {
    const w = world();
    act(w, w.S.$id, "secret work");
    act(w, w.P.$id, "public work");
    act(w, null, "workspace renamed");
    expect((await call(`/api/projects/${w.S.$id}`, { method: "DELETE", session: w.owner.session })).status).toBe(200);

    const mia = await list(w.mia.session, w);
    const miaSeen = mia.documents.map((a) => a.description);
    expect(miaSeen).toEqual(expect.arrayContaining(["public work", "workspace renamed"]));
    expect(miaSeen).not.toContain("secret work");
    expect(miaSeen).not.toContain("Project deleted"); // recorded against the deleted project
    expect(mia.total).toBe(mia.documents.length);

    // Pat had access while the project existed; it is gone now, so Pat is treated like Mia.
    expect((await list(w.pat.session, w)).documents.map((a) => a.description)).not.toContain("secret work");

    const owner = await list(w.owner.session, w);
    expect(owner.documents.map((a) => a.description)).toEqual(expect.arrayContaining(["secret work", "Project deleted", "public work", "workspace renamed"]));
  });

  it("keeps workspace events visible while a hidden private project exists", async () => {
    const w = world();
    act(w, w.S.$id, "secret work");
    act(w, null, "member joined");
    const mia = await list(w.mia.session, w);
    expect(mia.documents.map((a) => a.description)).toEqual(["member joined"]);
    expect(mia.total).toBe(1);
  });

  it("keeps totals and pages exact with more than 100 visible projects", async () => {
    const w = world();
    const many = Array.from({ length: 120 }, (_, i) => seedProject(w.ws, `P${i}`));
    for (let i = 0; i < 120; i += 1) act(w, many[i].$id, `work ${i}`);
    for (let i = 0; i < 7; i += 1) act(w, w.S.$id, `secret ${i}`);
    act(w, null, "workspace event");

    const page1 = await list(w.mia.session, w, "&limit=50&offset=0");
    const page3 = await list(w.mia.session, w, "&limit=50&offset=100");
    expect(page1.total).toBe(121);
    expect(page1.documents).toHaveLength(50);
    expect(page3.documents).toHaveLength(21);
    expect([...page1.documents, ...page3.documents].some((a) => a.description.startsWith("secret"))).toBe(false);
  });
});

describe("G6: invite codes", () => {
  it("GET /workspaces shows the code only to members who can invite", async () => {
    const w = world();
    const asOwner = await call("/api/workspaces", { session: w.owner.session });
    expect(asOwner.body.data.documents[0].inviteCode).toBe("ABC123");
    for (const who of [w.mia, w.vic]) {
      const res = await call("/api/workspaces", { session: who.session });
      expect(res.status).toBe(200);
      expect(res.body.data.documents[0].inviteCode).toBe("");
    }
  });

  it("joining returns the workspace without its code; wrong codes are refused", async () => {
    const w = world();
    const newcomer = seedUser("Nia");
    expect((await call(`/api/workspaces/${w.ws}/join`, { session: newcomer.session, json: { code: "abc123" } })).status).toBe(400);
    expect((await call(`/api/workspaces/${w.ws}/info?inviteCode=ABC12`, { session: newcomer.session })).status).toBe(404);
    expect((await call(`/api/workspaces/${w.ws}/info?inviteCode=ABC123`, { session: newcomer.session })).status).toBe(200);
    const joined = await call(`/api/workspaces/${w.ws}/join`, { session: newcomer.session, json: { code: "ABC123" } });
    expect(joined.status).toBe(200);
    expect(joined.body.data.inviteCode).toBe("");
    expect(joined.body.data.$id).toBe(w.ws);
  });

  it("a workspace without a code can never be joined or looked up by code", async () => {
    const w = world();
    emulator.collection("workspaces").get(w.ws)!.inviteCode = "";
    const outsider = seedUser("Oz");
    expect((await call(`/api/workspaces/${w.ws}/info?inviteCode=`, { session: outsider.session })).status).toBe(404);
    expect((await call(`/api/workspaces/${w.ws}/join`, { session: outsider.session, json: { code: " " } })).status).toBe(400);
  });

  it("resetting creates a new 6-character code; the old link stops working", async () => {
    const w = world();
    const reset = await call(`/api/workspaces/${w.ws}/reset-invite-code`, { method: "POST", session: w.owner.session });
    expect(reset.status).toBe(200);
    const code = emulator.collection("workspaces").get(w.ws)!.inviteCode as string;
    expect(code).toMatch(/^[A-Za-z0-9]{6}$/);
    const outsider = seedUser("Oz");
    expect((await call(`/api/workspaces/${w.ws}/info?inviteCode=ABC123`, { session: outsider.session })).status).toBe(404);
    expect((await call(`/api/workspaces/${w.ws}/info?inviteCode=${code}`, { session: outsider.session })).status).toBe(200);
  });
});

describe("G7: notifications go only to people who can still see the story", () => {
  const notesFor = (userId: string) => emulator.all("notifications").filter((n) => n.recipientId === userId);

  it("a reply does not notify an author who has left the workspace", async () => {
    const w = world();
    const parent = seedComment(w.p1, { $id: w.mia.user.$id, name: "Mia" }, "question");
    emulator.collection("members").delete(w.miaM.$id);
    const res = await call("/api/comments", { session: w.owner.session, json: { taskId: w.p1.$id, content: "answer", parentCommentId: parent.$id } });
    expect(res.status).toBe(200);
    expect(notesFor(w.mia.user.$id)).toHaveLength(0);
  });

  it("a mention on a private story notifies only members who can see it", async () => {
    const w = world();
    const res = await call("/api/comments", { session: w.owner.session, json: { taskId: w.s1.$id, content: "@Mia and @Pat please look" } });
    expect(res.status).toBe(200);
    expect(notesFor(w.mia.user.$id)).toHaveLength(0);
    expect(notesFor(w.pat.user.$id).map((n) => n.type)).toContain("COMMENT_MENTIONED");
  });

  it("an assignee who lost access to the private project gets no comment or status notification", async () => {
    const w = world();
    w.revoke(w.S, w.patM);
    expect((await call("/api/comments", { session: w.owner.session, json: { taskId: w.s1.$id, content: "update" } })).status).toBe(200);
    expect((await call(`/api/tasks/${w.s1.$id}`, { method: "PATCH", session: w.owner.session, json: { status: "IN_PROGRESS" } })).status).toBe(200);
    expect(notesFor(w.pat.user.$id)).toHaveLength(0);
  });

  it("still notifies an assignee who can see the story", async () => {
    const w = world();
    expect((await call(`/api/tasks/${w.s1.$id}`, { method: "PATCH", session: w.owner.session, json: { status: "IN_PROGRESS" } })).status).toBe(200);
    expect(notesFor(w.pat.user.$id).map((n) => n.type)).toEqual(["TASK_STATUS_CHANGED"]);
  });
});
