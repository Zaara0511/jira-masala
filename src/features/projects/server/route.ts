import { z } from "zod";
import { Hono } from "hono";
import { ID, Query, type Databases } from "node-appwrite";
import { zValidator } from "@hono/zod-validator";
import { createActivity } from "@/features/activities/server/service";
import { EventCategory, EventAction } from "@/features/activities/types";

import type { Task } from "@/features/tasks/types";
import { computeTaskAnalytics } from "@/lib/analytics";
import { getRequestTimeZone } from "@/lib/server/timezone";
import { analyzeProjectHealth } from "@/features/ai/server/project-health";

import { DATABASE_ID, PROJECTS_ID, TASKS_ID } from "@/config";
import { sessionMiddleware } from "@/lib/session-middleware";
import { requireAdmin, requireMember, requireWorkspace } from "@/lib/server/access";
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

      const { project: existingProject, member } = await loadProjectForUser(databases, projectId, user.$id);

      // Deleting a project removes every story, comment and notification in
      // it and cannot be undone, so it is admin-only, like deleting a
      // workspace. Renaming a project stays open to members.
      requireAdmin(member, "delete projects");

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

      const { project, member } = await loadProjectForUser(databases, projectId, user.$id);

      // BUG-07: all-time counts (the cards are labelled "Total …").
      const tasks = await listAllDocuments<Task>(databases, TASKS_ID, [
        Query.equal("projectId", projectId),
        Query.equal("workspaceId", project.workspaceId),
      ]);

      return c.json({
        data: computeTaskAnalytics(tasks, member.$id, { timeZone: getRequestTimeZone(c) }),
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

      await requireMember(databases, workspaceId, user.$id);

      // The project must belong to the requested workspace, so a projectId
      // alone can never cross workspace boundaries.
      const project = await getDocumentOrNull<Project>(databases, PROJECTS_ID, projectId);
      if (!project || project.workspaceId !== workspaceId) {
        throw notFound("Project not found");
      }

      const health = await analyzeProjectHealth(databases, workspaceId, projectId, {
        timeZone: getRequestTimeZone(c),
      });

      return c.json({ data: health });
    }
  )

export default app;
