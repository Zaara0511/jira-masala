import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

import { TaskStatus } from "@/features/tasks/types";
import { dueDateField } from "@/features/tasks/schemas";
import { sessionMiddleware } from "@/lib/session-middleware";
import { requireMemberInWorkspace, requireProjectInWorkspace } from "@/lib/server/access";
import { hiddenProjectIds, loadAccess, loadTaskAccess, requireWorkspacePermission } from "@/lib/server/authz";
import { WorkspacePermission } from "@/lib/rbac";
import { notFound } from "@/lib/server/errors";
import { getRequestTimeZone } from "@/lib/server/timezone";

import { detectBottlenecks } from "../lib/bottlenecks";
import { explainChangeImpact } from "../lib/change-impact";
import { buildHandoverBrief } from "../lib/handover";
import { loadCommentsForTasks, loadInsightContext, toInsightTask } from "./service";

/**
 * Insights API. Every endpoint:
 * - requires a session and membership of the workspace (403 otherwise),
 * - takes the workspace from the stored documents, never from the client
 *   alone (project, member and story are checked to belong to it),
 * - is read-only: nothing here writes to the database.
 */

const scopeSchema = z.object({
  workspaceId: z.string().trim().min(1),
  projectId: z.string().trim().min(1).optional(),
});

const app = new Hono()
  .get("/bottlenecks", sessionMiddleware, zValidator("query", scopeSchema), async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { workspaceId, projectId } = c.req.valid("query");

    const access = await loadAccess(databases, workspaceId, user.$id);
    requireWorkspacePermission(access, WorkspacePermission.VIEW_INSIGHTS);
    const hidden = await hiddenProjectIds(databases, access);
    if (projectId) {
      await requireProjectInWorkspace(databases, projectId, workspaceId);
      if (hidden.has(projectId)) throw notFound("Project not found");
    }

    const context = await loadInsightContext(databases, workspaceId, { projectId, hiddenProjectIds: hidden });
    const report = detectBottlenecks({
      tasks: context.tasks,
      statusChanges: context.statusChanges,
      memberNames: context.memberNames,
      dependencies: context.dependencies,
      contextTasks: context.contextTasks,
      timeZone: getRequestTimeZone(c),
    });

    return c.json({ data: report });
  })
  .get(
    "/handover",
    sessionMiddleware,
    zValidator("query", scopeSchema.extend({ memberId: z.string().trim().min(1) })),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { workspaceId, projectId, memberId } = c.req.valid("query");

      // Any member may prepare a handover: every story and comment in it is
      // already visible to workspace members.
      const access = await loadAccess(databases, workspaceId, user.$id);
      requireWorkspacePermission(access, WorkspacePermission.GENERATE_HANDOVER, "Viewers cannot prepare handover briefs");
      await requireMemberInWorkspace(databases, memberId, workspaceId);
      const hidden = await hiddenProjectIds(databases, access);
      if (projectId) {
        await requireProjectInWorkspace(databases, projectId, workspaceId);
        if (hidden.has(projectId)) throw notFound("Project not found");
      }

      // Only what the caller may see goes into someone else's brief.
      const context = await loadInsightContext(databases, workspaceId, { projectId, hiddenProjectIds: hidden });
      const theirTaskIds = context.tasks.filter((t) => t.assigneeId === memberId).map((t) => t.id);
      const comments = await loadCommentsForTasks(databases, workspaceId, theirTaskIds);

      const brief = buildHandoverBrief({
        memberId,
        tasks: context.tasks,
        comments,
        statusChanges: context.statusChanges,
        memberNames: context.memberNames,
        dependencies: context.dependencies,
        contextTasks: context.contextTasks,
        timeZone: getRequestTimeZone(c),
      });

      return c.json({ data: brief });
    },
  )
  .post(
    "/change-impact",
    sessionMiddleware,
    zValidator(
      "json",
      z.object({
        taskId: z.string().trim().min(1),
        changes: z
          .object({
            assigneeId: z.string().trim().min(1).optional(),
            dueDate: dueDateField.optional(),
            weight: z.number().int().min(1).max(13).nullable().optional(),
            status: z.enum(TaskStatus).optional(),
          })
          .strict(),
      }),
    ),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { taskId, changes } = c.req.valid("json");

      const { task, access } = await loadTaskAccess(databases, taskId, user.$id);
      const hidden = await hiddenProjectIds(databases, access);
      if (changes.assigneeId && changes.assigneeId !== task.assigneeId) {
        await requireMemberInWorkspace(databases, changes.assigneeId, task.workspaceId);
      }

      const context = await loadInsightContext(databases, task.workspaceId, { withHistory: false, hiddenProjectIds: hidden });
      const impact = explainChangeImpact({
        task: toInsightTask(task),
        change: changes,
        workspaceTasks: context.tasks,
        memberNames: context.memberNames,
        dependencies: context.dependencies,
        timeZone: getRequestTimeZone(c),
      });

      return c.json({ data: impact });
    },
  );

export default app;
