import type { Notification } from "./types";

/**
 * Where a notification leads (BUG-17). Comment notifications carry the
 * comment as their entity but always store the story's taskId, so the story
 * is the destination for anything task-related.
 */
export function notificationHref(notification: Notification, workspaceId: string): string | null {
  if (notification.taskId) return `/workspaces/${workspaceId}/tasks/${notification.taskId}`;
  if (notification.entityType === "task" && notification.entityId) {
    return `/workspaces/${workspaceId}/tasks/${notification.entityId}`;
  }
  if (notification.projectId) return `/workspaces/${workspaceId}/projects/${notification.projectId}`;
  if (notification.entityType === "project" && notification.entityId) {
    return `/workspaces/${workspaceId}/projects/${notification.entityId}`;
  }
  return null;
}
