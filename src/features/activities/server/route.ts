import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { Query } from "node-appwrite";

import { sessionMiddleware } from "@/lib/session-middleware";
import { hiddenProjectIds, loadAccess, projectScopeQueries, requireWorkspacePermission } from "@/lib/server/authz";
import { notFound, safeErrorSummary, isKeyPermissionError } from "@/lib/server/errors";
import { WorkspacePermission } from "@/lib/rbac";
import { DATABASE_ID, ACTIVITIES_ID } from "@/config";
import { Activity } from "../types";

const app = new Hono()
  .get(
    "/",
    sessionMiddleware,
    zValidator(
      "query",
      z.object({
        workspaceId: z.string().min(1),
        projectId: z.string().nullish(),
        userId: z.string().nullish(),
        eventCategory: z.string().nullish(),
        action: z.string().nullish(),
        limit: z.coerce.number().int().min(1).max(100).optional().default(20),
        offset: z.coerce.number().int().min(0).optional().default(0),
      })
    ),
    async (c) => {
      const user = c.get("user");
      const databases = c.get("databases");

      const {
        workspaceId,
        projectId,
        userId,
        eventCategory,
        action,
        limit,
        offset
      } = c.req.valid("query");

      const access = await loadAccess(databases, workspaceId, user.$id);
      requireWorkspacePermission(access, WorkspacePermission.VIEW_ACTIVITY);
      const hidden = await hiddenProjectIds(databases, access);
      if (projectId && hidden.has(projectId)) throw notFound("Project not found");

      const queries = [
        Query.equal("workspaceId", workspaceId),
        Query.orderDesc("$createdAt"),
        Query.limit(limit),
        Query.offset(offset)
      ];

      if (projectId) queries.push(Query.equal("projectId", projectId));
      // G5: only activity from projects the caller can see now, plus genuine
      // workspace events (no project). History of deleted projects is shown
      // to owners and admins only. A positive filter keeps totals exact.
      queries.push(...(await projectScopeQueries(databases, access)));
      if (userId) queries.push(Query.equal("userId", userId));
      if (eventCategory) queries.push(Query.equal("eventCategory", eventCategory));
      if (action) queries.push(Query.equal("action", action));

      try {
        const activities = await databases.listDocuments<Activity>(
          DATABASE_ID,
          ACTIVITIES_ID,
          queries
        );

        return c.json({ data: activities });
      } catch (error) {
        if (isKeyPermissionError(error)) throw error;
        console.error("Failed to list activities", safeErrorSummary(error));
        return c.json({ data: { documents: [], total: 0 } });
      }
    }
  );

export default app;
