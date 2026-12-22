import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { Query } from "node-appwrite";

import { sessionMiddleware } from "@/lib/session-middleware";
import { DATABASE_ID, NOTIFICATIONS_ID } from "@/config";
import { Notification } from "../types";
import { loadAccess, projectScopeQueries } from "@/lib/server/authz";
import { getDocumentOrNull } from "@/lib/server/documents";
import { forbidden, notFound } from "@/lib/server/errors";

const app = new Hono()
  .get(
    "/",
    sessionMiddleware,
    zValidator("query", z.object({ workspaceId: z.string() })),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { workspaceId } = c.req.valid("query");

      const access = await loadAccess(databases, workspaceId, user.$id);
      // G2: notifications about projects the caller can no longer see are not listed.
      const scope = await projectScopeQueries(databases, access);

      const notifications = await databases.listDocuments<Notification>(
        DATABASE_ID,
        NOTIFICATIONS_ID,
        [
          Query.equal("workspaceId", workspaceId),
          Query.equal("recipientId", user.$id),
          ...scope,
          Query.orderDesc("$createdAt"),
          Query.limit(50),
        ]
      );

      return c.json({ data: notifications });
    }
  )
  .post(
    "/:notificationId/read",
    sessionMiddleware,
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { notificationId } = c.req.param();

      const notification = await getDocumentOrNull<Notification>(databases, NOTIFICATIONS_ID, notificationId);
      if (!notification) throw notFound("Notification not found");

      if (notification.recipientId !== user.$id) {
        throw forbidden("This notification belongs to someone else");
      }
      // G2: only current members act on a workspace's notifications.
      await loadAccess(databases, notification.workspaceId, user.$id);

      const updated = await databases.updateDocument<Notification>(
        DATABASE_ID,
        NOTIFICATIONS_ID,
        notificationId,
        {
          isRead: true,
        }
      );

      return c.json({ data: updated });
    }
  )
  .post(
    "/read-all",
    sessionMiddleware,
    zValidator("json", z.object({ workspaceId: z.string() })),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { workspaceId } = c.req.valid("json");
      // G2: only current members act on a workspace's notifications.
      await loadAccess(databases, workspaceId, user.$id);

      const notifications = await databases.listDocuments<Notification>(
        DATABASE_ID,
        NOTIFICATIONS_ID,
        [
          Query.equal("workspaceId", workspaceId),
          Query.equal("recipientId", user.$id),
          Query.orderDesc("$createdAt"),
          Query.limit(50),
        ]
      );

      const promises = notifications.documents.map((n) =>
        databases.updateDocument(DATABASE_ID, NOTIFICATIONS_ID, n.$id, {
          isRead: true,
        })
      );

      await Promise.all(promises);

      return c.json({ success: true });
    }
  );

export default app;
