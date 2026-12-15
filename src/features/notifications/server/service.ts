import { Databases, ID } from "node-appwrite";
import { NOTIFICATIONS_ID, DATABASE_ID } from "@/config";
import { NotificationType } from "../types";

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
    console.error("Failed to create notification", error);
    return null;
  }
}
