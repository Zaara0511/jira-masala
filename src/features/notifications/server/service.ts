import { Databases, ID } from "node-appwrite";
import { NOTIFICATIONS_ID, DATABASE_ID, PROJECTS_ID } from "@/config";
import type { Project } from "@/features/projects/types";
import { loadAccess } from "@/lib/server/authz";
import { getDocumentOrNull } from "@/lib/server/documents";
import { NotificationType } from "../types";
import { safeErrorSummary } from "@/lib/server/errors";

/**
 * G7: may this user receive a notification about this workspace (and
 * project)? They must still be a member and able to see the project.
 * Covers every caller: mentions, replies, assignees and status changes.
 */
export async function canReceiveNotification(
  databases: Databases,
  recipientId: string,
  workspaceId: string,
  projectId?: string,
): Promise<boolean> {
  let access;
  try {
    access = await loadAccess(databases, workspaceId, recipientId);
  } catch {
    return false; // not (or no longer) a member
  }
  if (!projectId) return true;
  const project = await getDocumentOrNull<Project>(databases, PROJECTS_ID, projectId);
  if (!project || project.workspaceId !== workspaceId) return false;
  return access.projectRole(project) !== null;
}

interface CreateNotificationProps {
  databases: Databases;
  recipientId: string;
  workspaceId: string;
  projectId?: string;
  taskId?: string;
  actorId: string;
  actorName: string;
  type: NotificationType;
  title: string;
  message: string;
  entityType: string;
  entityId: string;
  entityName: string;
}

export async function createNotification({
  databases,
  recipientId,
  workspaceId,
  projectId,
  taskId,
  actorId,
  actorName,
  type,
  title,
  message,
  entityType,
  entityId,
  entityName,
}: CreateNotificationProps) {
  try {
    if (!(await canReceiveNotification(databases, recipientId, workspaceId, projectId))) return null;

    const payload: Record<string, unknown> = {
      recipientId,
      workspaceId,
      actorId,
      actorName,
      type,
      title,
      message,
      entityType,
      entityId,
      entityName,
      isRead: false,
    };

    if (projectId) payload.projectId = projectId;
    if (taskId) payload.taskId = taskId;

    const notification = await databases.createDocument(
      DATABASE_ID,
      NOTIFICATIONS_ID,
      ID.unique(),
      payload
    );

    return notification;
  } catch (error) {
    // A notification is a side effect: failing to create one must not fail
    // (and invite a retry of) the story or comment that was already saved.
    console.error("Failed to create notification", safeErrorSummary(error));
    return null;
  }
}
