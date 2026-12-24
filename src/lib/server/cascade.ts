import "server-only";

import { Query, type Databases, type Storage } from "node-appwrite";

import {
  ACTIVITIES_ID,
  COMMENTS_ID,
  DATABASE_ID,
  IMAGES_BUCKET_ID,
  MEMBERS_ID,
  NOTIFICATIONS_ID,
  EPICS_ENABLED,
  EPICS_ID,
  PROJECTS_ID,
  SPRINTS_ENABLED,
  SPRINTS_ID,
  TASKS_ID,
  WORKSPACES_ID,
} from "@/config";

import { deleteAllDocuments, listAllDocuments } from "./documents";
import { deleteProjectMemberships } from "./authz";
import {
  deleteDependenciesOfProject,
  deleteDependenciesOfTask,
  deleteDependenciesOfWorkspace,
} from "@/features/dependencies/server/service";
import { isAppwriteNotFound, safeErrorSummary } from "./errors";
import { buildBucketFileUrl, extractBucketFileId } from "./uploads";

/**
 * Safe deletion strategy (BUG-02, BUG-03, POT-09).
 *
 * Appwrite (node-appwrite 14) offers no multi-document transactions, so every
 * cascade deletes children first and the parent last:
 *
 *   - If a step fails, the parent still exists and the caller keeps the
 *     permission to retry; a retry resumes where it stopped (404s from
 *     already-deleted documents are ignored).
 *   - Each child collection is re-listed until empty, so documents created
 *     concurrently while the cascade runs are removed too.
 *   - Readers tolerate a missing parent (lists show "no project" rather
 *     than crashing), so a partially finished cascade is never fatal.
 */

async function deleteDocumentIfExists(databases: Databases, collectionId: string, id: string) {
  try {
    await databases.deleteDocument(DATABASE_ID, collectionId, id);
  } catch (error) {
    if (!isAppwriteNotFound(error)) throw error;
  }
}

/**
 * Delete an icon file, unless another project or workspace still uses it.
 * Existing data may already share files (G3), so the reference check runs
 * after the owning document is gone.
 */
async function deleteFileIfOurs(databases: Databases, storage: Storage | undefined, imageUrl: unknown) {
  if (!storage) return;
  const fileId = extractBucketFileId(imageUrl);
  if (!fileId) return;
  const urls = Array.from(new Set([String(imageUrl), buildBucketFileUrl(fileId)]));
  // An icon problem must never fail the deletion it belongs to. If we cannot
  // tell whether the file is still used, keep it.
  try {
    const [projects, workspaces] = await Promise.all([
      databases.listDocuments(DATABASE_ID, PROJECTS_ID, [Query.equal("imageUrl", urls), Query.limit(1)]),
      databases.listDocuments(DATABASE_ID, WORKSPACES_ID, [Query.equal("imageUrl", urls), Query.limit(1)]),
    ]);
    if (projects.total > 0 || workspaces.total > 0) return;
  } catch (error) {
    console.warn("[cascade] Could not check whether the image file is still used; keeping it", fileId, safeErrorSummary(error));
    return;
  }
  try {
    await storage.deleteFile(IMAGES_BUCKET_ID, fileId);
  } catch (error) {
    // A missing file or a file we may not delete must not block the cascade.
    console.warn("[cascade] Could not delete image file", fileId, safeErrorSummary(error));
  }
}

/** Delete one story with its comments and notifications. */
export async function deleteTaskCascade(databases: Databases, taskId: string) {
  await deleteDependenciesOfTask(databases, taskId);
  await deleteAllDocuments(databases, COMMENTS_ID, [Query.equal("taskId", taskId)]);
  await deleteAllDocuments(databases, NOTIFICATIONS_ID, [Query.equal("taskId", taskId)]);
  await deleteDocumentIfExists(databases, TASKS_ID, taskId);
}

/** Delete every story of a project, then the project itself. */
export async function deleteProjectCascade(
  databases: Databases,
  project: { $id: string; imageUrl?: string },
  storage?: Storage,
) {
  const projectId = project.$id;
  await deleteDependenciesOfProject(databases, projectId);
  await deleteProjectMemberships(databases, [Query.equal("projectId", projectId)]);
  await deleteAllDocuments(databases, COMMENTS_ID, [Query.equal("projectId", projectId)]);
  await deleteAllDocuments(databases, NOTIFICATIONS_ID, [Query.equal("projectId", projectId)]);
  await deleteAllDocuments(databases, TASKS_ID, [Query.equal("projectId", projectId)]);
  if (SPRINTS_ENABLED) await deleteAllDocuments(databases, SPRINTS_ID, [Query.equal("projectId", projectId)]);
  if (EPICS_ENABLED) await deleteAllDocuments(databases, EPICS_ID, [Query.equal("projectId", projectId)]);
  await deleteDocumentIfExists(databases, PROJECTS_ID, projectId);
  // Final sweep: a story created between the task pass and the project delete.
  await deleteAllDocuments(databases, TASKS_ID, [Query.equal("projectId", projectId)]);
  await deleteFileIfOurs(databases, storage, project.imageUrl);
}

/**
 * Delete a workspace and everything that belongs to it.
 *
 * Order: other members first (stops their writes), then comments,
 * notifications, stories, projects and activity entries, then the workspace
 * document, and the caller's own membership last so a failed run can always
 * be retried by the same admin.
 */
export async function deleteWorkspaceCascade(
  databases: Databases,
  storage: Storage | undefined,
  input: { workspaceId: string; adminMemberId: string; imageUrl?: string },
) {
  const { workspaceId, adminMemberId } = input;
  const byWorkspace = [Query.equal("workspaceId", workspaceId)];

  await deleteAllDocuments(databases, MEMBERS_ID, [...byWorkspace, Query.notEqual("$id", adminMemberId)]);

  const projects = await listAllDocuments<{ $id: string; imageUrl?: string } & import("node-appwrite").Models.Document>(
    databases,
    PROJECTS_ID,
    byWorkspace,
  );

  await deleteDependenciesOfWorkspace(databases, workspaceId);
  await deleteProjectMemberships(databases, byWorkspace);
  await deleteAllDocuments(databases, COMMENTS_ID, byWorkspace);
  await deleteAllDocuments(databases, NOTIFICATIONS_ID, byWorkspace);
  await deleteAllDocuments(databases, TASKS_ID, byWorkspace);
  if (SPRINTS_ENABLED) await deleteAllDocuments(databases, SPRINTS_ID, byWorkspace);
  if (EPICS_ENABLED) await deleteAllDocuments(databases, EPICS_ID, byWorkspace);
  await deleteAllDocuments(databases, PROJECTS_ID, byWorkspace);
  await deleteAllDocuments(databases, ACTIVITIES_ID, byWorkspace);

  for (const project of projects) {
    await deleteFileIfOurs(databases, storage, project.imageUrl);
  }

  await deleteDocumentIfExists(databases, WORKSPACES_ID, workspaceId);
  await deleteFileIfOurs(databases, storage, input.imageUrl);

  // Final sweep for anything written concurrently, then the admin's membership.
  await deleteAllDocuments(databases, TASKS_ID, byWorkspace);
  await deleteAllDocuments(databases, PROJECTS_ID, byWorkspace);
  await deleteAllDocuments(databases, MEMBERS_ID, byWorkspace);
}
