import "server-only";

import { createHash } from "node:crypto";
import { Query, type Databases } from "node-appwrite";

import { DATABASE_ID, DEPENDENCIES_ID, TASKS_ID } from "@/config";
import type { DependencySummary, Task } from "@/features/tasks/types";
import { deleteAllDocuments, getDocumentsByIds, listAllDocuments, MAX_QUERY_VALUES } from "@/lib/server/documents";
import { isTerminal } from "@/lib/story-scales";

import type { Dependency } from "../types";

/**
 * The dependencies collection is new. Until it exists in an Appwrite
 * project, reads behave as "no dependencies" and cascades skip it, so story
 * lists and deletes keep working on a project that has not been migrated.
 * Writes still fail loudly (the route answers 503).
 */
export function isMissingCollection(error: unknown) {
  const e = error as { code?: number; type?: string; message?: string };
  return e?.code === 404 && (e.type === "collection_not_found" || /collection/i.test(e.message ?? ""));
}

let warned = false;
async function tolerant<T>(fallback: T, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (!isMissingCollection(error)) throw error;
    if (!warned) {
      warned = true;
      console.warn("[dependencies] Collection not found; treating as no dependencies. Create it (see docs/STORY_DEPENDENCY_ENGINE.md).");
    }
    return fallback;
  }
}

/**
 * Deterministic document ID for an edge (<= 36 chars, Appwrite-safe). Two
 * concurrent requests for the same pair collide on the ID, so Appwrite
 * itself guarantees there is never a duplicate edge.
 */
export function dependencyDocumentId(blockerId: string, blockedId: string) {
  return `dep${createHash("sha256").update(`${blockerId}>${blockedId}`).digest("hex").slice(0, 33)}`;
}

export const listWorkspaceDependencies = (databases: Databases, workspaceId: string) =>
  tolerant<Dependency[]>([], () =>
    listAllDocuments<Dependency>(databases, DEPENDENCIES_ID, [Query.equal("workspaceId", workspaceId)]),
  );

/** Edges touching any of these stories (either end), read in batches. */
export async function listDependenciesForTasks(databases: Databases, workspaceId: string, taskIds: string[]) {
  return tolerant<Dependency[]>([], async () => {
    const byId = new Map<string, Dependency>();
    for (let i = 0; i < taskIds.length; i += MAX_QUERY_VALUES) {
      const batch = taskIds.slice(i, i + MAX_QUERY_VALUES);
      const [asBlocked, asBlocker] = await Promise.all([
        listAllDocuments<Dependency>(databases, DEPENDENCIES_ID, [Query.equal("workspaceId", workspaceId), Query.equal("blockedId", batch)]),
        listAllDocuments<Dependency>(databases, DEPENDENCIES_ID, [Query.equal("workspaceId", workspaceId), Query.equal("blockerId", batch)]),
      ]);
      for (const d of [...asBlocked, ...asBlocker]) byId.set(d.$id, d);
    }
    return Array.from(byId.values());
  });
}

/**
 * Dependency counts for a page of stories: how many blockers, how many of
 * them unfinished, and how much unfinished work waits on each story.
 */
export async function dependencySummaries(databases: Databases, tasks: Task[]): Promise<Map<string, DependencySummary>> {
  const result = new Map<string, DependencySummary>();
  if (tasks.length === 0) return result;
  const workspaceId = tasks[0].workspaceId;
  const ids = tasks.map((t) => t.$id);
  const edges = await listDependenciesForTasks(databases, workspaceId, ids);
  if (edges.length === 0) return result;

  const known = new Map(tasks.map((t) => [t.$id, t]));
  const missing = Array.from(new Set(edges.flatMap((e) => [e.blockerId, e.blockedId]))).filter((id) => !known.has(id));
  for (const t of await getDocumentsByIds<Task>(databases, TASKS_ID, missing)) known.set(t.$id, t);
  const done = (id: string) => isTerminal(known.get(id)?.status);

  for (const id of ids) {
    const blockers = edges.filter((e) => e.blockedId === id);
    const waiting = edges.filter((e) => e.blockerId === id && known.has(e.blockedId) && !done(e.blockedId));
    if (blockers.length === 0 && waiting.length === 0) continue;
    result.set(id, {
      blockedBy: blockers.length,
      openBlockers: blockers.filter((e) => known.has(e.blockerId) && !done(e.blockerId)).length,
      blocking: waiting.length,
    });
  }
  return result;
}

// ── Cascades (all tolerant of a missing collection) ─────────────────────────

export async function deleteDependenciesOfTask(databases: Databases, taskId: string) {
  await tolerant(undefined, async () => {
    await deleteAllDocuments(databases, DEPENDENCIES_ID, [Query.equal("blockerId", taskId)]);
    await deleteAllDocuments(databases, DEPENDENCIES_ID, [Query.equal("blockedId", taskId)]);
  });
}

export async function deleteDependenciesOfProject(databases: Databases, projectId: string) {
  await tolerant(undefined, async () => {
    await deleteAllDocuments(databases, DEPENDENCIES_ID, [Query.equal("blockerProjectId", projectId)]);
    await deleteAllDocuments(databases, DEPENDENCIES_ID, [Query.equal("blockedProjectId", projectId)]);
  });
}

export async function deleteDependenciesOfWorkspace(databases: Databases, workspaceId: string) {
  await tolerant(undefined, () => deleteAllDocuments(databases, DEPENDENCIES_ID, [Query.equal("workspaceId", workspaceId)]));
}

/** Keep the stored project IDs right when a story moves to another project. */
export async function updateDependencyProjects(databases: Databases, task: Pick<Task, "$id" | "workspaceId" | "projectId">) {
  await tolerant(undefined, async () => {
    const edges = await listDependenciesForTasks(databases, task.workspaceId, [task.$id]);
    await Promise.all(
      edges.map((e) =>
        databases.updateDocument(DATABASE_ID, DEPENDENCIES_ID, e.$id, {
          ...(e.blockerId === task.$id ? { blockerProjectId: task.projectId } : {}),
          ...(e.blockedId === task.$id ? { blockedProjectId: task.projectId } : {}),
        }),
      ),
    );
  });
}
