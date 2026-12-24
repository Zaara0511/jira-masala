import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { ID, Query, type Databases } from "node-appwrite";

import { sessionMiddleware } from "@/lib/session-middleware";
import {
  DATABASE_ID,
  COMMENTS_ID,
  TASKS_ID,
  MEMBERS_ID,
  PROJECTS_ID,
} from "@/config";
import type { Project } from "@/features/projects/types";
import { createAdminClient } from "@/lib/appwrite";
import { loadAccess, loadTaskAccess, requireProjectPermission } from "@/lib/server/authz";
import { ProjectPermission } from "@/lib/rbac";
import { getDocumentOrNull, getUserSummaries, listAllDocuments } from "@/lib/server/documents";
import { badRequest, forbidden, notFound, safeErrorSummary } from "@/lib/server/errors";

import { createActivity } from "@/features/activities/server/service";
import {
  EventAction,
  EventCategory,
} from "@/features/activities/types";

import { createNotification } from "@/features/notifications/server/service";
import { NotificationType } from "@/features/notifications/types";
import type { Member } from "@/features/members/types";
import type { Task } from "@/features/tasks/types";

import { Comment } from "../types";

const MAX_COMMENT_LENGTH = 5000;

/**
 * The project a comment belongs to: its own projectId, else its story's.
 * A legacy orphan (project already deleted) behaves as a public project,
 * as stories do in loadTaskAccess.
 */
async function projectOfComment(
  databases: Databases,
  comment: Pick<Comment, "workspaceId" | "projectId">,
  task: Pick<Task, "projectId"> | null,
): Promise<Pick<Project, "$id" | "isPrivate">> {
  const projectId = comment.projectId || task?.projectId || "";
  const project = projectId ? await getDocumentOrNull<Project>(databases, PROJECTS_ID, projectId) : null;
  return project ?? { $id: projectId, isPrivate: false };
}

const app = new Hono()

  // ============================================================
  // GET COMMENTS
  // ============================================================
  .get(
    "/",
    sessionMiddleware,
    zValidator(
      "query",
      z.object({
        taskId: z.string().min(1),
      })
    ),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { taskId } = c.req.valid("query");

      // The membership result used to be ignored, so any signed-in user
      // could read any story's comments. Now: the story's project must be
      // visible to the caller (private projects 404).
      const { project, access } = await loadTaskAccess(databases, taskId, user.$id);
      requireProjectPermission(access, project, ProjectPermission.VIEW_STORIES);

      const comments = await databases.listDocuments<Comment>(
        DATABASE_ID,
        COMMENTS_ID,
        [
          Query.equal("taskId", taskId),
          Query.orderAsc("$createdAt"),
          Query.limit(100),
        ]
      );

      return c.json({ data: comments });
    }
  )

  // ============================================================
  // CREATE COMMENT
  // ============================================================
  .post(
    "/",
    sessionMiddleware,
    zValidator(
      "json",
      z.object({
        taskId: z.string().min(1),
        content: z.string().trim().min(1).max(MAX_COMMENT_LENGTH),
        parentCommentId: z.string().optional(),
      })
    ),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");

      const {
        taskId,
        content,
        parentCommentId,
      } = c.req.valid("json");

      const { task, project, access } = await loadTaskAccess(databases, taskId, user.$id);
      requireProjectPermission(access, project, ProjectPermission.COMMENT, "Viewers cannot comment in this project");

      // If this is a reply, the parent must belong to the same task.
      let parentComment: Comment | null = null;
      if (parentCommentId) {
        parentComment = await getDocumentOrNull<Comment>(databases, COMMENTS_ID, parentCommentId);
        if (
          !parentComment ||
          parentComment.taskId !== taskId ||
          parentComment.workspaceId !== task.workspaceId
        ) {
          throw badRequest("Invalid parent comment");
        }
      }

      // workspaceId / projectId / author come from the server, never the client.
      const comment = await databases.createDocument<Comment>(
        DATABASE_ID,
        COMMENTS_ID,
        ID.unique(),
        {
          workspaceId: task.workspaceId,
          projectId: task.projectId,
          taskId,
          authorId: user.$id,
          authorName: user.name,
          content,
          ...(parentCommentId ? { parentCommentId } : {}),
          isEdited: false,
        }
      );

      // ========================================================
      // ACTIVITY LOG
      // ========================================================
      await createActivity({
        databases,
        workspaceId: task.workspaceId,
        projectId: task.projectId,
        userId: user.$id,
        userName: user.name,
        eventCategory: EventCategory.TASKS,
        action: EventAction.CREATED,
        entityType: "comment",
        entityId: comment.$id,
        entityName: task.name,
        description: `${user.name} commented on "${task.name}"`,
      });

      // ========================================================
      // NOTIFICATIONS
      // ========================================================
      // task.assigneeId is a MEMBER document ID, not an Appwrite user ID.
      const recipients = new Set<string>();

      if (task.assigneeId) {
        const assigneeMember = await getDocumentOrNull<Member>(databases, MEMBERS_ID, task.assigneeId);
        if (
          assigneeMember &&
          assigneeMember.workspaceId === task.workspaceId &&
          assigneeMember.userId !== user.$id
        ) {
          recipients.add(assigneeMember.userId);
        }
      }

      if (parentComment && parentComment.authorId !== user.$id) {
        recipients.add(parentComment.authorId);
      }

      for (const recipientId of Array.from(recipients)) {
        const isReply = parentComment?.authorId === recipientId;

        await createNotification({
          databases,
          recipientId,
          workspaceId: task.workspaceId,
          projectId: task.projectId,
          taskId,
          actorId: user.$id,
          actorName: user.name,
          type: isReply ? NotificationType.COMMENT_REPLIED : NotificationType.TASK_COMMENTED,
          title: isReply ? "New reply to your comment" : "New comment on your story",
          message: isReply
            ? `${user.name} replied to your comment on "${task.name}"`
            : `${user.name} commented on "${task.name}"`,
          entityType: "comment",
          entityId: comment.$id,
          entityName: task.name,
        });
      }

      // ========================================================
      // @MENTIONS
      // ========================================================
      // POT-12: mentioning yourself intentionally creates no notification.
      const mentions = content.match(/@([A-Za-z0-9]+(?:\s+[A-Za-z0-9]+)*)/g);

      if (mentions) {
        const mentionText = mentions.map((m) => m.substring(1).trim().toLowerCase());

        try {
          const workspaceMembers = await listAllDocuments<Member>(databases, MEMBERS_ID, [
            Query.equal("workspaceId", task.workspaceId),
          ]);
          const { users } = await createAdminClient();
          const names = await getUserSummaries(users, workspaceMembers.map((m) => m.userId));

          for (const member of workspaceMembers) {
            const name = names.get(member.userId)?.name;
            if (!name || member.userId === user.$id) continue;

            // "@Alice Smith said" is captured greedily, so accept a mention
            // that starts with the member's full name.
            const lower = name.toLowerCase();
            const mentioned = mentionText.some(
              (text) => text === lower || text.startsWith(`${lower} `),
            );

            if (mentioned) {
              await createNotification({
                databases,
                recipientId: member.userId,
                workspaceId: task.workspaceId,
                projectId: task.projectId,
                taskId,
                actorId: user.$id,
                actorName: user.name,
                type: NotificationType.COMMENT_MENTIONED,
                title: "You were mentioned",
                message: `${user.name} mentioned you in a comment on "${task.name}"`,
                entityType: "comment",
                entityId: comment.$id,
                entityName: task.name,
              });
            }
          }
        } catch (error) {
          console.error("Failed to process mentions:", safeErrorSummary(error));
        }
      }

      return c.json({ data: comment }, 200);
    }
  )

  // ============================================================
  // UPDATE COMMENT
  // ============================================================
  .patch(
    "/:commentId",
    sessionMiddleware,
    zValidator(
      "json",
      z.object({
        content: z.string().trim().min(1).max(MAX_COMMENT_LENGTH),
      })
    ),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { commentId } = c.req.param();
      const { content } = c.req.valid("json");

      const existingComment = await getDocumentOrNull<Comment>(databases, COMMENTS_ID, commentId);
      if (!existingComment) throw notFound("Comment not found");

      const access = await loadAccess(databases, existingComment.workspaceId, user.$id);
      const task = await getDocumentOrNull<Task>(databases, TASKS_ID, existingComment.taskId);
      // G1: the comment's project must still be visible, and editing needs
      // permission to comment there (a Viewer cannot rewrite old comments).
      const commentProject = await projectOfComment(databases, existingComment, task);
      if (!access.projectRole(commentProject)) throw notFound("Comment not found");

      // Only the author can edit (moderators may delete, not rewrite).
      if (existingComment.authorId !== user.$id) {
        throw forbidden("You can only edit your own comments");
      }
      if (!access.canInProject(commentProject, ProjectPermission.COMMENT)) {
        throw forbidden("You can no longer comment in this project");
      }

      const taskName = task?.name ?? "a deleted story";

      const comment = await databases.updateDocument<Comment>(
        DATABASE_ID,
        COMMENTS_ID,
        commentId,
        {
          content,
          isEdited: true,
        }
      );

      await createActivity({
        databases,
        workspaceId: existingComment.workspaceId,
        projectId: existingComment.projectId,
        userId: user.$id,
        userName: user.name,
        eventCategory: EventCategory.TASKS,
        action: EventAction.UPDATED,
        entityType: "comment",
        entityId: comment.$id,
        entityName: taskName,
        description: `${user.name} edited a comment on "${taskName}"`,
      });

      return c.json({ data: comment }, 200);
    }
  )

  // ============================================================
  // DELETE COMMENT
  // ============================================================
  .delete(
    "/:commentId",
    sessionMiddleware,
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { commentId } = c.req.param();

      const existingComment = await getDocumentOrNull<Comment>(databases, COMMENTS_ID, commentId);
      if (!existingComment) throw notFound("Comment not found");

      const access = await loadAccess(databases, existingComment.workspaceId, user.$id);
      // POT-09: a comment left behind by a deleted story can still be removed.
      const task = await getDocumentOrNull<Task>(databases, TASKS_ID, existingComment.taskId);
      // G1: a comment in a project the caller can no longer see is hidden from them.
      const commentProject = await projectOfComment(databases, existingComment, task);
      if (!access.projectRole(commentProject)) throw notFound("Comment not found");

      // The author can delete their comment; project admins can moderate
      // (delete) anyone's comments in their project.
      if (existingComment.authorId !== user.$id) {
        if (!access.canInProject(commentProject, ProjectPermission.MODERATE_COMMENTS)) {
          throw forbidden("You can only delete your own comments");
        }
      }

      const taskName = task?.name ?? "a deleted story";

      await databases.deleteDocument(DATABASE_ID, COMMENTS_ID, commentId);

      await createActivity({
        databases,
        workspaceId: existingComment.workspaceId,
        projectId: existingComment.projectId,
        userId: user.$id,
        userName: user.name,
        eventCategory: EventCategory.TASKS,
        action: EventAction.DELETED,
        entityType: "comment",
        entityId: commentId,
        entityName: taskName,
        description: `${user.name} deleted a comment on "${taskName}"`,
      });

      return c.json({ data: { $id: commentId } }, 200);
    }
  );

export default app;
