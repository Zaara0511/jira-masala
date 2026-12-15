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
