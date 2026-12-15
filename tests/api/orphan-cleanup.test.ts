import { Client, Databases } from "node-appwrite";
import { describe, expect, it } from "vitest";

import { deleteOrphans, findOrphans } from "../../scripts/orphans";
import { emulator, seedComment, seedTask, seedTwoWorkspaces, useEmulator } from "../support/api";

useEmulator();

const adminDatabases = () =>
  new Databases(
    new Client().setEndpoint("http://appwrite.test/v1").setProject("test-project").setKey("test-api-key"),
  );

describe("Orphan cleanup script (legacy data from BUG-02 / BUG-03 / POT-09)", () => {
  it("finds and deletes only records whose parent is gone", async () => {
    const { alice, a, projectA, taskA } = seedTwoWorkspaces();
    const keepComment = seedComment(taskA, alice.user);

    // Legacy orphans, as the old deletes left them behind.
    const orphanTask = seedTask({ workspaceId: a.workspace.$id, projectId: "deleted-project", assigneeId: a.member.$id });
    const orphanComment = emulator.insert("comments", { workspaceId: a.workspace.$id, taskId: "deleted-task", authorId: alice.user.$id, content: "x" });
    const orphanMember = emulator.insert("members", { workspaceId: "deleted-ws", userId: alice.user.$id, role: "ADMIN" });
    const orphanProject = emulator.insert("projects", { workspaceId: "deleted-ws", name: "Ghost" });

    const db = adminDatabases();
    const found = await findOrphans(db);
    expect(found.tasks.map((d) => d.$id)).toEqual([orphanTask.$id]);
    expect(found.comments.map((d) => d.$id)).toEqual([orphanComment.$id]);
    expect(found.members.map((d) => d.$id)).toEqual([orphanMember.$id]);
    expect(found.projects.map((d) => d.$id)).toEqual([orphanProject.$id]);

    // Dry run deletes nothing.
    expect(emulator.collection("tasks").has(orphanTask.$id)).toBe(true);

    expect(await deleteOrphans(db, found)).toBe(4);
    expect(emulator.collection("tasks").has(orphanTask.$id)).toBe(false);
    expect(emulator.collection("tasks").has(taskA.$id)).toBe(true);
    expect(emulator.collection("comments").has(keepComment.$id)).toBe(true);
    expect(emulator.collection("projects").has(projectA.$id)).toBe(true);
  });
});

describe("Due-date normalisation script (POT-02 legacy data)", () => {
  it("rewrites local-midnight instants to UTC midnight of the intended day", async () => {
    const { normalizeDueDates } = await import("../../scripts/due-dates");
    const { a, projectA } = seedTwoWorkspaces();
    const legacy = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, dueDate: "2026-12-16T18:30:00.000Z" });
    const canonical = seedTask({ workspaceId: a.workspace.$id, projectId: projectA.$id, assigneeId: a.member.$id, dueDate: "2026-12-20T00:00:00.000Z" });

    const dry = await normalizeDueDates(adminDatabases(), { apply: false });
    expect(dry.map((c) => c.id)).toEqual([legacy.$id]);
    expect(emulator.collection("tasks").get(legacy.$id)!.dueDate).toBe("2026-12-16T18:30:00.000+00:00");

    await normalizeDueDates(adminDatabases(), { apply: true });
    expect(emulator.collection("tasks").get(legacy.$id)!.dueDate).toBe("2026-12-17T00:00:00.000+00:00");
    expect(emulator.collection("tasks").get(canonical.$id)!.dueDate).toBe("2026-12-20T00:00:00.000+00:00");
  });
});
