import { z } from "zod";
import { Hono } from "hono";
import { ID, Query, type Databases } from "node-appwrite";
import { zValidator } from "@hono/zod-validator";
import { createActivity } from "@/features/activities/server/service";
import { EventCategory, EventAction } from "@/features/activities/types";
import { endOfMonth, startOfMonth, subMonths } from "date-fns";

import { TaskStatus } from "@/features/tasks/types";
import { getMember } from "@/features/members/utils";
import { analyzeProjectHealth } from "@/features/ai/server/project-health";

import { DATABASE_ID, PROJECTS_ID, TASKS_ID } from "@/config";
import { sessionMiddleware } from "@/lib/session-middleware";
import { requireMember, requireWorkspace } from "@/lib/server/access";
import { deleteProjectCascade } from "@/lib/server/cascade";
import { getDocumentOrNull, listAllDocuments } from "@/lib/server/documents";
import { badRequest, notFound } from "@/lib/server/errors";
import { resolveImageField } from "@/lib/server/uploads";

import { createProjectSchema, updateProjectSchema } from "../schemas";

import { Project } from "../types";

/** Load a project and check the current user is a member of its workspace. */
async function loadProjectForUser(databases: Databases, projectId: string, userId: string) {
  const project = await getDocumentOrNull<Project>(databases, PROJECTS_ID, projectId);
  if (!project) throw notFound("Project not found");
  const member = await requireMember(databases, project.workspaceId, userId);
  return { project, member };
}

const app = new Hono()
  .post(
    "/",
    sessionMiddleware,
    zValidator("form", createProjectSchema),
    async (c) => {
      const databases = c.get("databases");
      const storage = c.get("storage");
      const user = c.get("user");

      const { name, image, workspaceId } = c.req.valid("form");

      await requireMember(databases, workspaceId, user.$id);
      await requireWorkspace(databases, workspaceId);

      // BUG-16: validated upload, or a URL from our own bucket only.
      const imageUrl = await resolveImageField(storage, image);

      const project = await databases.createDocument<Project>(
        DATABASE_ID,
        PROJECTS_ID,
        ID.unique(),
        {
          name,
          imageUrl: imageUrl ?? "",
          workspaceId
        },
      );

      await createActivity({
        databases,
        workspaceId,
        projectId: project.$id,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.PROJECTS,
        action: EventAction.CREATED,
        entityType: "project",
        entityId: project.$id,
        entityName: project.name,
        description: "Project created"
      });

      return c.json({ data: project });
    }
  )
  .get(
    "/",
    sessionMiddleware,
    zValidator("query", z.object({ workspaceId: z.string().min(1) })),
    async (c) => {
      const user = c.get("user");
      const databases = c.get("databases");

      const { workspaceId } = c.req.valid("query");

      await requireMember(databases, workspaceId, user.$id);

      const projects = await listAllDocuments<Project>(databases, PROJECTS_ID, [
        Query.equal("workspaceId", workspaceId),
        Query.orderDesc("$createdAt"),
      ]);

      return c.json({ data: { documents: projects, total: projects.length } });
    }
  )
  .get(
    "/:projectId",
    sessionMiddleware,
    async (c) => {
      const user = c.get("user");
      const databases = c.get("databases");
      const { projectId } = c.req.param();

      const { project } = await loadProjectForUser(databases, projectId, user.$id);

      return c.json({ data: project });
    }
  )
  .patch(
    "/:projectId",
    sessionMiddleware,
    zValidator("form", updateProjectSchema),
    async (c) => {
      const databases = c.get("databases");
      const storage = c.get("storage");
      const user = c.get("user");

      const { projectId } = c.req.param();
      const { name, image } = c.req.valid("form");

      const { project: existingProject } = await loadProjectForUser(databases, projectId, user.$id);

      const imageUrl = await resolveImageField(storage, image);

      const update: Record<string, unknown> = {};
      if (name !== undefined) update.name = name;
      if (imageUrl !== undefined) update.imageUrl = imageUrl;
      if (Object.keys(update).length === 0) throw badRequest("No changes were provided");

      const project = await databases.updateDocument<Project>(
        DATABASE_ID,
        PROJECTS_ID,
        projectId,
        update,
      );

      await createActivity({
        databases,
        workspaceId: existingProject.workspaceId,
        projectId: project.$id,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.PROJECTS,
        action: EventAction.UPDATED,
        entityType: "project",
        entityId: project.$id,
        entityName: project.name,
        description: "Project updated"
      });

      return c.json({ data: project });
    }
  )
  .delete(
    "/:projectId",
    sessionMiddleware,
    async (c) => {
      const databases = c.get("databases");
      const storage = c.get("storage");
      const user = c.get("user");

      const { projectId } = c.req.param();

      const { project: existingProject } = await loadProjectForUser(databases, projectId, user.$id);

      // BUG-03: delete the project's stories (and their comments and
      // notifications) before the project itself.
      await deleteProjectCascade(databases, existingProject, storage);

      await createActivity({
        databases,
        workspaceId: existingProject.workspaceId,
        projectId: existingProject.$id,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.PROJECTS,
        action: EventAction.DELETED,
        entityType: "project",
        entityId: existingProject.$id,
        entityName: existingProject.name,
        description: "Project deleted"
      });

      return c.json({ data: { $id: existingProject.$id } });
    }
  )
  .get(
    "/:projectId/analytics",
    sessionMiddleware,
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { projectId } = c.req.param();

      const project = await databases.getDocument<Project>(
        DATABASE_ID,
        PROJECTS_ID,
        projectId
      );

      const member = await getMember({
        databases,
        workspaceId: project.workspaceId,
        userId: user.$id,
      });


      if (!member) {
        return c.json({ error: "Unauthorized" }, 401);
      }

      const now = new Date();
      const thisMonthStart = startOfMonth(now);
      const thisMonthEnd = endOfMonth(now);
      const lastMonthStart = startOfMonth(subMonths(now, 1));
      const lastMonthEnd = endOfMonth(subMonths(now, 1));

      const thisMonthTasks = await databases.listDocuments(
        DATABASE_ID,
        TASKS_ID,
        [
          Query.equal("projectId", projectId),
          Query.greaterThanEqual("$createdAt", thisMonthStart.toISOString()),
          Query.lessThanEqual("$createdAt", thisMonthEnd.toISOString())
        ]
      );

      const lastMonthTasks = await databases.listDocuments(
        DATABASE_ID,
        TASKS_ID,
        [
          Query.equal("projectId", projectId),
          Query.greaterThanEqual("$createdAt", lastMonthStart.toISOString()),
          Query.lessThanEqual("$createdAt", lastMonthEnd.toISOString())
        ]
      );

      const taskCount = thisMonthTasks.total;
      const taskDifference = taskCount - lastMonthTasks.total;

      const thisMonthAssignedTasks = await databases.listDocuments(
        DATABASE_ID,
        TASKS_ID,
        [
          Query.equal("projectId", projectId),
          Query.equal("assigneeId", member.$id),
          Query.greaterThanEqual("$createdAt", thisMonthStart.toISOString()),
          Query.lessThanEqual("$createdAt", thisMonthEnd.toISOString())
        ]
      );

      const lastMonthAssignedTasks = await databases.listDocuments(
        DATABASE_ID,
        TASKS_ID,
        [
          Query.equal("projectId", projectId),
          Query.equal("assigneeId", member.$id),
          Query.greaterThanEqual("$createdAt", lastMonthStart.toISOString()),
          Query.lessThanEqual("$createdAt", lastMonthEnd.toISOString())
        ]
      );

      const assignedTaskCount = thisMonthAssignedTasks.total;
      const assignedTaskDifference =
        assignedTaskCount - lastMonthAssignedTasks.total;

      const thisMonthIncompleteTasks = await databases.listDocuments(
        DATABASE_ID,
        TASKS_ID,
        [
          Query.equal("projectId", projectId),
          Query.notEqual("status", TaskStatus.DONE),
          Query.greaterThanEqual("$createdAt", thisMonthStart.toISOString()),
          Query.lessThanEqual("$createdAt", thisMonthEnd.toISOString())
        ]
      );

      const lastMonthIncompleteTasks = await databases.listDocuments(
        DATABASE_ID,
        TASKS_ID,
        [
          Query.equal("projectId", projectId),
          Query.notEqual("status", TaskStatus.DONE),
          Query.greaterThanEqual("$createdAt", lastMonthStart.toISOString()),
          Query.lessThanEqual("$createdAt", lastMonthEnd.toISOString())
        ]
      );

      const incompleteTaskCount = thisMonthIncompleteTasks.total;
      const incompleteTaskDifference =
        incompleteTaskCount - lastMonthIncompleteTasks.total;

      const thisMonthCompletedTasks = await databases.listDocuments(
        DATABASE_ID,
        TASKS_ID,
        [
          Query.equal("projectId", projectId),
          Query.equal("status", TaskStatus.DONE),
          Query.greaterThanEqual("$createdAt", thisMonthStart.toISOString()),
          Query.lessThanEqual("$createdAt", thisMonthEnd.toISOString())
        ]
      );

      const lastMonthCompletedTasks = await databases.listDocuments(
        DATABASE_ID,
        TASKS_ID,
        [
          Query.equal("projectId", projectId),
          Query.equal("status", TaskStatus.DONE),
          Query.greaterThanEqual("$createdAt", lastMonthStart.toISOString()),
          Query.lessThanEqual("$createdAt", lastMonthEnd.toISOString())
        ]
      );

      const completedTaskCount = thisMonthCompletedTasks.total;
      const completedTaskDifference =
        completedTaskCount - lastMonthCompletedTasks.total;

      const thisMonthOverdueTasks = await databases.listDocuments(
        DATABASE_ID,
        TASKS_ID,
        [
          Query.equal("projectId", projectId),
          Query.notEqual("status", TaskStatus.DONE),
          Query.lessThan("dueDate", now.toISOString()),
          Query.greaterThanEqual("$createdAt", thisMonthStart.toISOString()),
          Query.lessThanEqual("$createdAt", thisMonthEnd.toISOString())
        ]
      );

      const lastMonthOverdueTasks = await databases.listDocuments(
        DATABASE_ID,
        TASKS_ID,
        [
          Query.equal("projectId", projectId),
          Query.notEqual("status", TaskStatus.DONE),
          Query.lessThan("dueDate", now.toISOString()),
          Query.greaterThanEqual("$createdAt", lastMonthStart.toISOString()),
          Query.lessThanEqual("$createdAt", lastMonthEnd.toISOString())
        ]
      );

      const overdueTaskCount = thisMonthOverdueTasks.total;
      const overdueTaskDifference =
        overdueTaskCount - lastMonthOverdueTasks.total;

      return c.json({
        data: {
          taskCount,
          taskDifference,
          assignedTaskCount,
          assignedTaskDifference,
          completedTaskCount,
          completedTaskDifference,
          incompleteTaskCount,
          incompleteTaskDifference,
          overdueTaskCount,
          overdueTaskDifference,
        },
      });
    }
  )
  .get(
    "/:projectId/health",
    sessionMiddleware,
    zValidator("query", z.object({ workspaceId: z.string().min(1) })),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { projectId } = c.req.param();
      const { workspaceId } = c.req.valid("query");

      // 1–2. Authenticate (sessionMiddleware) + verify workspace membership.
      const member = await getMember({
        databases,
        workspaceId,
        userId: user.$id,
      });

      if (!member) {
        return c.json({ error: "Unauthorized" }, 401);
      }

      // 3–4. Fetch the project and verify it belongs to the requested
      // workspace, so a projectId alone can never cross workspace boundaries.
      let project: Project;
      try {
        project = await databases.getDocument<Project>(
          DATABASE_ID,
          PROJECTS_ID,
          projectId,
        );
      } catch {
        return c.json({ error: "Project not found" }, 404);
      }

      if (project.workspaceId !== workspaceId) {
        return c.json({ error: "Unauthorized" }, 401);
      }

      try {
        // 5. Run the deterministic health engine (no business logic here).
        const health = await analyzeProjectHealth(
          databases,
          workspaceId,
          projectId,
        );

        return c.json({ data: health });
      } catch (error) {
        console.error("Failed to analyze project health:", error);
        return c.json({ error: "Failed to analyze project health" }, 500);
      }
    }
  )

export default app;
