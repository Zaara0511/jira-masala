import { describe, expect, it, vi } from "vitest";

// Sprints are switched on by their collection setting (read when the app loads).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_APPWRITE_SPRINTS_ID = "sprints";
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
  const { workspace, member: ownerM } = seedWorkspace("Acme", owner.user);
  const memberM = seedMember(workspace.$id, member.user, "MEMBER");
  const viewerM = emulator.insert("members", { workspaceId: workspace.$id, userId: viewer.user.$id, role: "VIEWER" });
  const P = seedProject(workspace.$id, "Payments");
  const Q = seedProject(workspace.$id, "Quality");
  const S = emulator.insert("projects", { workspaceId: workspace.$id, name: "Secret", imageUrl: "", isPrivate: true });
  const ws = workspace.$id;
  const t = (projectId: string, name: string, status = "TODO", weight?: number) =>
    seedTask({ workspaceId: ws, projectId, assigneeId: memberM.$id, name, status, weight });
  const p1 = t(P.$id, "Pay 1", "TODO", 3);
  const p2 = t(P.$id, "Pay 2", "DONE", 5);
  const p3 = t(P.$id, "Pay 3", "IN_PROGRESS");
  const q1 = t(Q.$id, "QA 1");
  const s1 = t(S.$id, "Secret 1");
  return { owner, member, viewer, outsider, ws, ownerM, memberM, viewerM, P, Q, S, p1, p2, p3, q1, s1 };
}

type World = ReturnType<typeof world>;
const create = (w: World, session: string, body: Record<string, unknown> = {}) =>
  call("/api/sprints", { session, json: { projectId: w.P.$id, name: "Sprint 1", ...body } });
const sprintDoc = (id: string) => emulator.all("sprints").find((x) => x.$id === id);
const taskDoc = (id: string) => emulator.all("tasks").find((x) => x.$id === id);

async function activeSprintWith(w: World, taskIds: string[]) {
  const sprint = (await create(w, w.owner.session)).body.data;
  expect((await call(`/api/sprints/${sprint.$id}/stories`, { session: w.member.session, json: { taskIds } })).status).toBe(200);
  expect((await call(`/api/sprints/${sprint.$id}/start`, { method: "POST", session: w.owner.session })).status).toBe(200);
  return sprint;
}

describe("Sprints: create and edit", () => {
  it("lets a project admin create a planned sprint; members, viewers and outsiders cannot", async () => {
    const w = world();
    const res = await create(w, w.owner.session, { startDate: "2027-01-04", endDate: "2027-01-18" });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: "Sprint 1", status: "PLANNED", projectId: w.P.$id, workspaceId: w.ws });
    expect((await create(w, w.member.session)).status).toBe(403);
    expect((await create(w, w.viewer.session)).status).toBe(403);
    expect((await create(w, w.outsider.session)).status).toBe(403);
    expect(emulator.all("sprints")).toHaveLength(1);
  });

  it("a project admin role (not workspace admin) is enough", async () => {
    const w = world();
    emulator.insert("projectMembers", { $id: projectMembershipId(w.P.$id, w.memberM.$id), workspaceId: w.ws, projectId: w.P.$id, memberId: w.memberM.$id, userId: w.member.user.$id, role: "ADMIN" });
    expect((await create(w, w.member.session)).status).toBe(200);
  });

  it("validates names and dates", async () => {
    const w = world();
    expect((await create(w, w.owner.session, { name: "x".repeat(65) })).status).toBe(400);
    expect((await create(w, w.owner.session, { name: "  " })).status).toBe(400);
    expect((await create(w, w.owner.session, { startDate: "2027-01-18", endDate: "2027-01-04" })).status).toBe(400);
  });

  it("stores names as plain text", async () => {
    const w = world();
    const res = await create(w, w.owner.session, { name: "<img src=x onerror=alert(1)>" });
    expect(res.status).toBe(200);
    expect(sprintDoc(res.body.data.$id)?.name).toBe("<img src=x onerror=alert(1)>");
  });

  it("renames and re-dates a sprint (admins only), and refuses an end before the start", async () => {
    const w = world();
    const sprint = (await create(w, w.owner.session, { startDate: "2027-01-04" })).body.data;
    expect((await call(`/api/sprints/${sprint.$id}`, { method: "PATCH", session: w.owner.session, json: { name: "Launch" } })).status).toBe(200);
    expect(sprintDoc(sprint.$id)?.name).toBe("Launch");
    expect((await call(`/api/sprints/${sprint.$id}`, { method: "PATCH", session: w.owner.session, json: { endDate: "2027-01-01" } })).status).toBe(400);
    expect((await call(`/api/sprints/${sprint.$id}`, { method: "PATCH", session: w.member.session, json: { name: "Nope" } })).status).toBe(403);
  });

  it("hides sprints of a private project from members who cannot see it (404)", async () => {
    const w = world();
    const secret = (await create(w, w.owner.session, { projectId: w.S.$id })).body.data;
    expect((await call(`/api/sprints?projectId=${w.S.$id}`, { session: w.member.session })).status).toBe(404);
    expect((await call(`/api/sprints/${secret.$id}/stories`, { session: w.member.session, json: { taskIds: [w.s1.$id] } })).status).toBe(404);
    expect((await call(`/api/sprints/${secret.$id}`, { method: "DELETE", session: w.member.session })).status).toBe(404);
  });
});

describe("Sprints: one active sprint per project", () => {
  it("starts a planned sprint, refuses a second active one, and lets only admins start", async () => {
    const w = world();
    const a = (await create(w, w.owner.session)).body.data;
    const b = (await create(w, w.owner.session, { name: "Sprint 2" })).body.data;
    expect((await call(`/api/sprints/${a.$id}/start`, { method: "POST", session: w.member.session })).status).toBe(403);
    const started = await call(`/api/sprints/${a.$id}/start`, { method: "POST", session: w.owner.session });
    expect(started.status).toBe(200);
    expect(sprintDoc(a.$id)).toMatchObject({ status: "ACTIVE" });
    expect(sprintDoc(a.$id)?.startDate).toBeTruthy();
    const second = await call(`/api/sprints/${b.$id}/start`, { method: "POST", session: w.owner.session });
    expect(second.status).toBe(409);
    expect(sprintDoc(b.$id)?.status).toBe("PLANNED");
    // A sprint in another project can be active at the same time.
    const other = (await create(w, w.owner.session, { projectId: w.Q.$id })).body.data;
    expect((await call(`/api/sprints/${other.$id}/start`, { method: "POST", session: w.owner.session })).status).toBe(200);
    // Starting an active sprint again is refused.
    expect((await call(`/api/sprints/${a.$id}/start`, { method: "POST", session: w.owner.session })).status).toBe(409);
  });
});

describe("Sprints: stories", () => {
  it("lets members add and remove stories; viewers cannot", async () => {
    const w = world();
    const sprint = (await create(w, w.owner.session)).body.data;
    expect((await call(`/api/sprints/${sprint.$id}/stories`, { session: w.viewer.session, json: { taskIds: [w.p1.$id] } })).status).toBe(403);
    const added = await call(`/api/sprints/${sprint.$id}/stories`, { session: w.member.session, json: { taskIds: [w.p1.$id, w.p3.$id] } });
    expect(added.status).toBe(200);
    expect(taskDoc(w.p1.$id)?.sprintId).toBe(sprint.$id);
    expect(taskDoc(w.p3.$id)?.sprintId).toBe(sprint.$id);
    expect((await call(`/api/sprints/${sprint.$id}/stories/${w.p1.$id}`, { method: "DELETE", session: w.viewer.session })).status).toBe(403);
    expect((await call(`/api/sprints/${sprint.$id}/stories/${w.p1.$id}`, { method: "DELETE", session: w.member.session })).status).toBe(200);
    expect(taskDoc(w.p1.$id)?.sprintId ?? null).toBeNull();
    expect(taskDoc(w.p1.$id)).toBeDefined();
  });

  it("refuses stories from another project and stories that do not exist", async () => {
    const w = world();
    const sprint = (await create(w, w.owner.session)).body.data;
    expect((await call(`/api/sprints/${sprint.$id}/stories`, { session: w.member.session, json: { taskIds: [w.q1.$id] } })).status).toBe(400);
    expect((await call(`/api/sprints/${sprint.$id}/stories`, { session: w.member.session, json: { taskIds: ["nope"] } })).status).toBe(400);
    expect(taskDoc(w.q1.$id)?.sprintId ?? null).toBeNull();
  });

  it("shows progress and points per sprint", async () => {
    const w = world();
    const sprint = (await create(w, w.owner.session)).body.data;
    await call(`/api/sprints/${sprint.$id}/stories`, { session: w.member.session, json: { taskIds: [w.p1.$id, w.p2.$id, w.p3.$id] } });
    const list = await call(`/api/sprints?projectId=${w.P.$id}`, { session: w.viewer.session });
    expect(list.status).toBe(200);
    const found = list.body.data.documents.find((x: { $id: string }) => x.$id === sprint.$id);
    expect(found.progress).toEqual({ stories: 3, doneStories: 1, points: 8, donePoints: 5, percent: 63 });
  });
});

describe("Sprints: complete", () => {
  it("moves unfinished stories to the backlog (no sprint) and keeps done ones in the sprint", async () => {
    const w = world();
    const sprint = await activeSprintWith(w, [w.p1.$id, w.p2.$id, w.p3.$id]);
    expect((await call(`/api/sprints/${sprint.$id}/complete`, { session: w.member.session, json: { moveTo: "backlog" } })).status).toBe(403);
    const done = await call(`/api/sprints/${sprint.$id}/complete`, { session: w.owner.session, json: { moveTo: "backlog" } });
    expect(done.status).toBe(200);
    expect(done.body.data.moved).toBe(2);
    expect(sprintDoc(sprint.$id)).toMatchObject({ status: "COMPLETED" });
    expect(sprintDoc(sprint.$id)?.completedAt).toBeTruthy();
    expect(taskDoc(w.p1.$id)?.sprintId ?? null).toBeNull();
    expect(taskDoc(w.p3.$id)?.sprintId ?? null).toBeNull();
    expect(taskDoc(w.p2.$id)?.sprintId).toBe(sprint.$id);
    // Statuses are not changed.
    expect(taskDoc(w.p1.$id)?.status).toBe("TODO");
    expect((await call(`/api/sprints/${sprint.$id}/complete`, { session: w.owner.session, json: { moveTo: "backlog" } })).status).toBe(409);
    // A completed sprint is history: no more stories added or removed.
    expect((await call(`/api/sprints/${sprint.$id}/stories`, { session: w.member.session, json: { taskIds: [w.p1.$id] } })).status).toBe(409);
    expect((await call(`/api/sprints/${sprint.$id}/stories/${w.p2.$id}`, { method: "DELETE", session: w.member.session })).status).toBe(409);
  });

  it("moves unfinished stories to a planned sprint of the same project", async () => {
    const w = world();
    const sprint = await activeSprintWith(w, [w.p1.$id, w.p2.$id]);
    const next = (await create(w, w.owner.session, { name: "Sprint 2" })).body.data;
    const elsewhere = (await create(w, w.owner.session, { projectId: w.Q.$id, name: "QA sprint" })).body.data;
    expect((await call(`/api/sprints/${sprint.$id}/complete`, { session: w.owner.session, json: { moveTo: "sprint", targetSprintId: elsewhere.$id } })).status).toBe(400);
    expect((await call(`/api/sprints/${sprint.$id}/complete`, { session: w.owner.session, json: { moveTo: "sprint", targetSprintId: sprint.$id } })).status).toBe(400);
    const res = await call(`/api/sprints/${sprint.$id}/complete`, { session: w.owner.session, json: { moveTo: "sprint", targetSprintId: next.$id } });
    expect(res.status).toBe(200);
    expect(taskDoc(w.p1.$id)?.sprintId).toBe(next.$id);
    expect(taskDoc(w.p2.$id)?.sprintId).toBe(sprint.$id);
  });

  it("only completes an active sprint", async () => {
    const w = world();
    const planned = (await create(w, w.owner.session)).body.data;
    expect((await call(`/api/sprints/${planned.$id}/complete`, { session: w.owner.session, json: { moveTo: "backlog" } })).status).toBe(409);
  });
});

describe("Sprints: deleting never deletes stories", () => {
  it("deleting a sprint keeps its stories and takes them out of the sprint", async () => {
    const w = world();
    const sprint = await activeSprintWith(w, [w.p1.$id, w.p2.$id]);
    expect((await call(`/api/sprints/${sprint.$id}`, { method: "DELETE", session: w.member.session })).status).toBe(403);
    expect((await call(`/api/sprints/${sprint.$id}`, { method: "DELETE", session: w.owner.session })).status).toBe(200);
    expect(sprintDoc(sprint.$id)).toBeUndefined();
    expect(taskDoc(w.p1.$id)).toBeDefined();
    expect(taskDoc(w.p2.$id)).toBeDefined();
    expect(taskDoc(w.p1.$id)?.sprintId ?? null).toBeNull();
    expect(taskDoc(w.p2.$id)?.sprintId ?? null).toBeNull();
  });

  it("moving a story to another project takes it out of its sprint", async () => {
    const w = world();
    const sprint = (await create(w, w.owner.session)).body.data;
    await call(`/api/sprints/${sprint.$id}/stories`, { session: w.member.session, json: { taskIds: [w.p1.$id] } });
    expect((await call(`/api/tasks/${w.p1.$id}`, { method: "PATCH", session: w.owner.session, json: { projectId: w.Q.$id } })).status).toBe(200);
    expect(taskDoc(w.p1.$id)?.sprintId ?? null).toBeNull();
  });

  it("deleting a project deletes its sprints", async () => {
    const w = world();
    await create(w, w.owner.session);
    await create(w, w.owner.session, { projectId: w.Q.$id });
    expect((await call(`/api/projects/${w.P.$id}`, { method: "DELETE", session: w.owner.session })).status).toBe(200);
    expect(emulator.all("sprints").map((x) => x.projectId)).toEqual([w.Q.$id]);
  });
});

describe("Sprints and live updates", () => {
  it("a sprint change is picked up by the change check", async () => {
    const w = world();
    const before = (await call(`/api/live?workspaceId=${w.ws}`, { session: w.member.session })).body.data.data;
    await create(w, w.owner.session);
    const after = (await call(`/api/live?workspaceId=${w.ws}`, { session: w.member.session })).body.data.data;
    expect(after).not.toBe(before);
  });
});
