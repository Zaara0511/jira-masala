import { describe, expect, it } from "vitest";

import { EmulatorError } from "../emulator/appwrite-emulator";
import { call, emulator, seedMember, seedProject, seedTask, seedUser, seedWorkspace, useEmulator } from "../support/api";

useEmulator();

/** Regression tests for the numbered QA bugs (server side). */

function board() {
  const owner = seedUser("Olivia");
  const mia = seedUser("Mia");
  const vic = seedUser("Vic");
  const { workspace, member: ownerM } = seedWorkspace("Acme", owner.user);
  const ws = workspace.$id;
  const miaM = seedMember(ws, mia.user, "MEMBER");
  emulator.insert("members", { workspaceId: ws, userId: vic.user.$id, role: "VIEWER" });
  const P = seedProject(ws, "Public");
  const S = emulator.insert("projects", { workspaceId: ws, name: "Secret", imageUrl: "", isPrivate: true });
  return { owner, mia, vic, ownerM, miaM, ws, P, S };
}

const column = (ws: string, status: string) =>
  emulator.all("tasks").filter((t) => t.workspaceId === ws && t.status === status)
    .sort((a, b) => Number(a.position) - Number(b.position) || String(a.$id).localeCompare(String(b.$id)));
const positionsOf = (ws: string, status: string) => column(ws, status).map((t) => Number(t.position));
const isUnique = (xs: number[]) => new Set(xs).size === xs.length;

describe("3. new stories get the next position in their column", () => {
  it("three new stories in one column get three different positions, in order", async () => {
    const w = board();
    seedTask({ workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name: "Existing", position: 1000 });
    const names = ["First", "Second", "Third"];
    for (const name of names) {
      const res = await call("/api/tasks", {
        session: w.owner.session,
        json: { workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name, status: "TODO", dueDate: "2031-01-01" },
      });
      expect(res.status).toBe(200);
    }
    expect(column(w.ws, "TODO").map((t) => t.name)).toEqual(["Existing", ...names]);
    expect(positionsOf(w.ws, "TODO")).toEqual([1000, 2000, 3000, 4000]);
  });

  it("a column at the 1,000,000 limit is renumbered instead of overflowing", async () => {
    const w = board();
    seedTask({ workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name: "A", position: 999_500 });
    seedTask({ workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name: "B", position: 1_000_000 });
    const res = await call("/api/tasks", {
      session: w.owner.session,
      json: { workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name: "C", status: "TODO", dueDate: "2031-01-01" },
    });
    expect(res.status).toBe(200);
    expect(column(w.ws, "TODO").map((t) => t.name)).toEqual(["A", "B", "C"]);
    const positions = positionsOf(w.ws, "TODO");
    expect(isUnique(positions) && positions.every((p) => p >= 1000 && p <= 1_000_000)).toBe(true);
  });
});

describe("4. moving a card places it against the whole column", () => {
  const move = (session: string, taskId: string, body: Record<string, unknown>) =>
    call(`/api/tasks/${taskId}/move`, { session, json: body });

  it("a hidden card between the visible neighbours keeps its place; no position repeats", async () => {
    const w = board();
    const t = (name: string, projectId: string, position: number, status = "TODO") =>
      seedTask({ workspaceId: w.ws, projectId, assigneeId: w.miaM.$id, name, position, status });
    const a = t("A", w.P.$id, 1000);
    t("Hidden", w.S.$id, 1500); // Mia cannot see the private project
    const b = t("B", w.P.$id, 2000);
    const m = t("Moved", w.P.$id, 1000, "BACKLOG");

    const res = await move(w.mia.session, m.$id, { status: "TODO", afterId: a.$id, beforeId: b.$id });
    expect(res.status).toBe(200);
    expect(column(w.ws, "TODO").map((x) => x.name)).toEqual(["A", "Moved", "Hidden", "B"]);
    expect(isUnique(positionsOf(w.ws, "TODO"))).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain("Hidden");
  });

  it("repairs duplicates and handles first place, last place and an empty column", async () => {
    const w = board();
    const t = (name: string, position: number, status = "TODO") =>
      seedTask({ workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name, position, status });
    const x = t("X", 2000);
    const y = t("Y", 2000); // existing duplicate
    const m = t("M", 1000, "BACKLOG");

    expect((await move(w.mia.session, m.$id, { status: "TODO", beforeId: x.$id })).status).toBe(200); // first
    expect(column(w.ws, "TODO").map((r) => r.name)[0]).toBe("M");
    expect(isUnique(positionsOf(w.ws, "TODO"))).toBe(true);

    expect((await move(w.mia.session, m.$id, { status: "TODO", afterId: y.$id })).status).toBe(200); // last
    expect(column(w.ws, "TODO").map((r) => r.name).at(-1)).toBe("M");

    expect((await move(w.mia.session, m.$id, { status: "IN_REVIEW" })).status).toBe(200); // empty column
    expect(positionsOf(w.ws, "IN_REVIEW")).toEqual([1000]);
    expect(emulator.all("activities").some((a) => a.action === "status_changed" && a.entityId === m.$id)).toBe(true);
  });

  it("renumbers a full gap (more than 100 cards) on the server in one request", async () => {
    const w = board();
    const cards = Array.from({ length: 150 }, (_, i) =>
      seedTask({ workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name: `C${i}`, position: 1000 + i }));
    const m = seedTask({ workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name: "M", status: "BACKLOG" });
    const res = await move(w.mia.session, m.$id, { status: "TODO", afterId: cards[0].$id, beforeId: cards[1].$id });
    expect(res.status).toBe(200);
    const names = column(w.ws, "TODO").map((r) => r.name);
    expect(names.slice(0, 3)).toEqual(["C0", "M", "C1"]);
    expect(isUnique(positionsOf(w.ws, "TODO"))).toBe(true);
  });

  it("keeps the move permission checks: viewer 403, outsider 403, hidden story or neighbour 404", async () => {
    const w = board();
    const a = seedTask({ workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name: "A" });
    const hidden = seedTask({ workspaceId: w.ws, projectId: w.S.$id, assigneeId: w.ownerM.$id, name: "Hidden" });
    const outsider = seedUser("Otto");
    expect((await move(w.vic.session, a.$id, { status: "DONE" })).status).toBe(403);
    expect((await move(outsider.session, a.$id, { status: "DONE" })).status).toBe(403);
    expect((await move(w.mia.session, hidden.$id, { status: "DONE" })).status).toBe(404);
    expect((await move(w.mia.session, a.$id, { status: "TODO", afterId: hidden.$id })).status).toBe(404);
    expect(emulator.all("tasks").find((t) => t.$id === a.$id)?.status).toBe("TODO");
  });
});

describe("7. sorting by status follows the workflow, across pages", () => {
  it("Backlog, Todo, In Progress, In Review, Done (and the reverse), page by page", async () => {
    const w = board();
    const statuses = ["DONE", "TODO", "IN_REVIEW", "BACKLOG", "IN_PROGRESS"];
    for (let i = 0; i < 12; i += 1) {
      seedTask({ workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name: `S${i}`, status: statuses[i % 5] });
    }
    const readAll = async (order: string) => {
      const seen: string[] = [];
      for (let offset = 0; offset < 15; offset += 5) {
        const res = await call(`/api/tasks?workspaceId=${w.ws}&sort=status&order=${order}&limit=5&offset=${offset}`, { session: w.owner.session });
        expect(res.status).toBe(200);
        expect(res.body.data.total).toBe(12);
        seen.push(...res.body.data.documents.map((t: { status: string }) => t.status));
      }
      return seen;
    };
    const workflow = ["BACKLOG", "TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"];
    const asc = await readAll("asc");
    expect(asc).toHaveLength(12);
    expect(asc).toEqual([...asc].sort((a, b) => workflow.indexOf(a) - workflow.indexOf(b)));
    const desc = await readAll("desc");
    expect(desc).toEqual([...desc].sort((a, b) => workflow.indexOf(b) - workflow.indexOf(a)));
    expect(new Set(desc).size).toBe(5);
  });
});

describe("Review 1: changing status with PATCH places the story last in its new column", () => {
  it("a status change gets a fresh, highest position; other edits keep the position", async () => {
    const w = board();
    const t = (name: string, status: string, position: number) =>
      seedTask({ workspaceId: w.ws, projectId: w.P.$id, assigneeId: w.miaM.$id, name, status, position });
    t("Done A", "DONE", 1000);
    t("Done B", "DONE", 2000);
    const moving = t("Moving", "TODO", 2000); // same number as Done B

    const res = await call(`/api/tasks/${moving.$id}`, { method: "PATCH", session: w.mia.session, json: { status: "DONE" } });
    expect(res.status).toBe(200);
    expect(column(w.ws, "DONE").map((x) => x.name)).toEqual(["Done A", "Done B", "Moving"]);
    expect(isUnique(positionsOf(w.ws, "DONE"))).toBe(true);

    const placed = Number(emulator.all("tasks").find((x) => x.$id === moving.$id)?.position);
    expect((await call(`/api/tasks/${moving.$id}`, { method: "PATCH", session: w.mia.session, json: { name: "Renamed" } })).status).toBe(200);
    expect((await call(`/api/tasks/${moving.$id}`, { method: "PATCH", session: w.mia.session, json: { status: "DONE" } })).status).toBe(200);
    expect(Number(emulator.all("tasks").find((x) => x.$id === moving.$id)?.position)).toBe(placed);
  });
});

describe("Review 2: an icon problem never fails a project or workspace deletion", () => {
  it("if the icon-in-use lookup fails, the project is still deleted, activity is recorded and the file is kept", async () => {
    const w = board();
    const url = "http://appwrite.test/v1/storage/buckets/images/files/icon-1/view?project=test-project";
    emulator.files.set("icon-1", { $id: "icon-1", bucketId: "images", name: "icon.png", mimeType: "image/png", sizeOriginal: 64, bytes: new Uint8Array(64) });
    emulator.collection("projects").get(w.P.$id)!.imageUrl = url;
    // The lookup lists workspaces by imageUrl; nothing else in a project delete lists that collection.
    emulator.faults.push((method, path) =>
      method === "GET" && path.endsWith("/collections/workspaces/documents")
        ? new EmulatorError(500, "general_unknown", "lookup failed")
        : null,
    );

    const res = await call(`/api/projects/${w.P.$id}`, { method: "DELETE", session: w.owner.session });
    expect(res.status).toBe(200);
    expect(emulator.all("projects").some((p) => p.$id === w.P.$id)).toBe(false);
    expect(emulator.all("activities").some((a) => a.description === "Project deleted")).toBe(true);
    expect(emulator.files.has("icon-1")).toBe(true); // kept when in doubt
  });

  it("the same holds for deleting a workspace", async () => {
    const w = board();
    const url = "http://appwrite.test/v1/storage/buckets/images/files/icon-2/view?project=test-project";
    emulator.files.set("icon-2", { $id: "icon-2", bucketId: "images", name: "icon.png", mimeType: "image/png", sizeOriginal: 64, bytes: new Uint8Array(64) });
    emulator.collection("workspaces").get(w.ws)!.imageUrl = url;
    emulator.faults.push((method, path) =>
      method === "GET" && path.endsWith("/collections/workspaces/documents") ? new EmulatorError(500, "general_unknown", "lookup failed") : null,
    );
    const res = await call(`/api/workspaces/${w.ws}`, { method: "DELETE", session: w.owner.session });
    expect(res.status).toBe(200);
    expect(emulator.all("workspaces").some((x) => x.$id === w.ws)).toBe(false);
    expect(emulator.files.has("icon-2")).toBe(true);
  });
});
