import { describe, expect, it, vi } from "vitest";

// Epics are switched on by their collection setting (read when the app loads).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_APPWRITE_EPICS_ID = "epics";
});

import { projectMembershipId } from "@/lib/server/authz";

import { call, emulator, seedMember, seedProject, seedTask, seedUser, seedWorkspace, useEmulator } from "../support/api";

useEmulator();

/** Owner Olivia, member Mia, viewer Vic, outsider Otto; projects P, Q (public) and S (private). */
function world() {
  const owner = seedUser("Olivia");
  const member = seedUser("Mia");
  const viewer = seedUser("Vic");
  const outsider = seedUser("Otto");
  const { workspace } = seedWorkspace("Acme", owner.user);
  const memberM = seedMember(workspace.$id, member.user, "MEMBER");
  emulator.insert("members", { workspaceId: workspace.$id, userId: viewer.user.$id, role: "VIEWER" });
  const P = seedProject(workspace.$id, "Payments");
  const Q = seedProject(workspace.$id, "Quality");
  const S = emulator.insert("projects", { workspaceId: workspace.$id, name: "Secret", imageUrl: "", isPrivate: true });
  const ws = workspace.$id;
  const t = (projectId: string, name: string, status = "TODO", weight?: number) =>
    seedTask({ workspaceId: ws, projectId, assigneeId: memberM.$id, name, status, weight });
  const p1 = t(P.$id, "Pay 1", "DONE", 3);
  const p2 = t(P.$id, "Pay 2", "TODO", 5);
  const p3 = t(P.$id, "Pay 3");
  const q1 = t(Q.$id, "QA 1");
  const s1 = t(S.$id, "Secret 1");
  return { owner, member, viewer, outsider, ws, memberM, P, Q, S, p1, p2, p3, q1, s1 };
}

type World = ReturnType<typeof world>;
const create = (w: World, session: string, body: Record<string, unknown> = {}) =>
  call("/api/epics", { session, json: { projectId: w.P.$id, name: "Checkout", color: "blue", ...body } });
const epicDoc = (id: string) => emulator.all("epics").find((x) => x.$id === id);
const taskDoc = (id: string) => emulator.all("tasks").find((x) => x.$id === id);
const addStories = (session: string, epicId: string, taskIds: string[]) => call(`/api/epics/${epicId}/stories`, { session, json: { taskIds } });

describe("Epics: create and edit", () => {
  it("lets a project admin create an epic with a colour; members, viewers and outsiders cannot", async () => {
    const w = world();
    const res = await create(w, w.owner.session);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: "Checkout", color: "blue", projectId: w.P.$id, workspaceId: w.ws });
    expect((await create(w, w.member.session)).status).toBe(403);
    expect((await create(w, w.viewer.session)).status).toBe(403);
    expect((await create(w, w.outsider.session)).status).toBe(403);
    expect(emulator.all("epics")).toHaveLength(1);
  });

  it("a project admin role is enough", async () => {
    const w = world();
    emulator.insert("projectMembers", { $id: projectMembershipId(w.P.$id, w.memberM.$id), workspaceId: w.ws, projectId: w.P.$id, memberId: w.memberM.$id, userId: w.member.user.$id, role: "ADMIN" });
    expect((await create(w, w.member.session)).status).toBe(200);
  });

  it("refuses colours outside the palette and bad names; stores names as plain text", async () => {
    const w = world();
    expect((await create(w, w.owner.session, { color: "red; background:url(x)" })).status).toBe(400);
    expect((await create(w, w.owner.session, { name: "x".repeat(65) })).status).toBe(400);
    const res = await create(w, w.owner.session, { name: "<script>alert(1)</script>" });
    expect(res.status).toBe(200);
    expect(epicDoc(res.body.data.$id)?.name).toBe("<script>alert(1)</script>");
  });

  it("renames and recolours (admins only)", async () => {
    const w = world();
    const epic = (await create(w, w.owner.session)).body.data;
    expect((await call(`/api/epics/${epic.$id}`, { method: "PATCH", session: w.owner.session, json: { name: "Payments v2", color: "green" } })).status).toBe(200);
    expect(epicDoc(epic.$id)).toMatchObject({ name: "Payments v2", color: "green" });
    expect((await call(`/api/epics/${epic.$id}`, { method: "PATCH", session: w.member.session, json: { color: "red" } })).status).toBe(403);
    expect((await call(`/api/epics/${epic.$id}`, { method: "PATCH", session: w.owner.session, json: { color: "#fff" } })).status).toBe(400);
  });

  it("hides epics of a private project from members who cannot see it (404)", async () => {
    const w = world();
    const secret = (await create(w, w.owner.session, { projectId: w.S.$id })).body.data;
    expect((await call(`/api/epics?projectId=${w.S.$id}`, { session: w.member.session })).status).toBe(404);
    expect((await addStories(w.member.session, secret.$id, [w.s1.$id])).status).toBe(404);
    expect((await call(`/api/epics/${secret.$id}`, { method: "DELETE", session: w.member.session })).status).toBe(404);
  });
});

describe("Epics: stories, progress and filter", () => {
  it("lets members group stories under an epic; viewers cannot; one epic per story", async () => {
    const w = world();
    const a = (await create(w, w.owner.session)).body.data;
    const b = (await create(w, w.owner.session, { name: "Refunds", color: "pink" })).body.data;
    expect((await addStories(w.viewer.session, a.$id, [w.p1.$id])).status).toBe(403);
    expect((await addStories(w.member.session, a.$id, [w.p1.$id, w.p2.$id])).status).toBe(200);
    expect(taskDoc(w.p1.$id)?.epicId).toBe(a.$id);
    // Adding to another epic moves it.
    expect((await addStories(w.member.session, b.$id, [w.p2.$id])).status).toBe(200);
    expect(taskDoc(w.p2.$id)?.epicId).toBe(b.$id);
    expect((await call(`/api/epics/${a.$id}/stories/${w.p1.$id}`, { method: "DELETE", session: w.viewer.session })).status).toBe(403);
    expect((await call(`/api/epics/${a.$id}/stories/${w.p1.$id}`, { method: "DELETE", session: w.member.session })).status).toBe(200);
    expect(taskDoc(w.p1.$id)?.epicId ?? null).toBeNull();
    expect((await call(`/api/epics/${a.$id}/stories/${w.p1.$id}`, { method: "DELETE", session: w.member.session })).status).toBe(404);
  });

  it("refuses stories from another project", async () => {
    const w = world();
    const epic = (await create(w, w.owner.session)).body.data;
    expect((await addStories(w.member.session, epic.$id, [w.q1.$id])).status).toBe(400);
    expect((await addStories(w.member.session, epic.$id, ["missing"])).status).toBe(400);
  });

  it("shows progress and points per epic", async () => {
    const w = world();
    const epic = (await create(w, w.owner.session)).body.data;
    await addStories(w.member.session, epic.$id, [w.p1.$id, w.p2.$id, w.p3.$id]);
    const list = await call(`/api/epics?projectId=${w.P.$id}`, { session: w.viewer.session });
    expect(list.status).toBe(200);
    expect(list.body.data.documents[0].progress).toEqual({ stories: 3, doneStories: 1, points: 8, donePoints: 3, percent: 38 });
  });

  it("filters the story list by epic, or by no epic", async () => {
    const w = world();
    const epic = (await create(w, w.owner.session)).body.data;
    await addStories(w.member.session, epic.$id, [w.p1.$id, w.p2.$id]);
    const names = async (q: string) =>
      ((await call(`/api/tasks?workspaceId=${w.ws}&projectId=${w.P.$id}${q}`, { session: w.member.session })).body.data.documents as Array<{ name: string }>).map((t) => t.name).sort();
    expect(await names(`&epicId=${epic.$id}`)).toEqual(["Pay 1", "Pay 2"]);
    expect(await names("&epicId=none")).toEqual(["Pay 3"]);
    expect(await names("")).toEqual(["Pay 1", "Pay 2", "Pay 3"]);
  });
});

describe("Epics: deleting never deletes stories", () => {
  it("deleting an epic keeps its stories and ungroups them", async () => {
    const w = world();
    const epic = (await create(w, w.owner.session)).body.data;
    await addStories(w.member.session, epic.$id, [w.p1.$id, w.p2.$id]);
    expect((await call(`/api/epics/${epic.$id}`, { method: "DELETE", session: w.member.session })).status).toBe(403);
    expect((await call(`/api/epics/${epic.$id}`, { method: "DELETE", session: w.owner.session })).status).toBe(200);
    expect(epicDoc(epic.$id)).toBeUndefined();
    for (const id of [w.p1.$id, w.p2.$id]) {
      expect(taskDoc(id)).toBeDefined();
      expect(taskDoc(id)?.epicId ?? null).toBeNull();
    }
  });

  it("moving a story to another project takes it out of its epic", async () => {
    const w = world();
    const epic = (await create(w, w.owner.session)).body.data;
    await addStories(w.member.session, epic.$id, [w.p2.$id]);
    expect((await call(`/api/tasks/${w.p2.$id}`, { method: "PATCH", session: w.owner.session, json: { projectId: w.Q.$id } })).status).toBe(200);
    expect(taskDoc(w.p2.$id)?.epicId ?? null).toBeNull();
  });

  it("deleting a project deletes its epics", async () => {
    const w = world();
    await create(w, w.owner.session);
    await create(w, w.owner.session, { projectId: w.Q.$id });
    expect((await call(`/api/projects/${w.P.$id}`, { method: "DELETE", session: w.owner.session })).status).toBe(200);
    expect(emulator.all("epics").map((x) => x.projectId)).toEqual([w.Q.$id]);
  });
});

describe("Epics without sprints", () => {
  it("work on their own: sprint routes stay 404 and no sprint field is touched", async () => {
    const w = world();
    expect((await call(`/api/sprints?projectId=${w.P.$id}`, { session: w.owner.session })).status).toBe(404);
    const epic = (await create(w, w.owner.session)).body.data;
    expect((await addStories(w.member.session, epic.$id, [w.p2.$id])).status).toBe(200);
    expect((await call(`/api/tasks/${w.p2.$id}`, { method: "PATCH", session: w.owner.session, json: { projectId: w.Q.$id } })).status).toBe(200);
    expect(emulator.all("tasks").every((t) => !("sprintId" in t))).toBe(true);
  });
});
