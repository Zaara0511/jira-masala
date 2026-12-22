import { z } from "zod";
import { Hono } from "hono";
import { ID, Query } from "node-appwrite";
import { zValidator } from "@hono/zod-validator";
import { createActivity } from "@/features/activities/server/service";
import { EventCategory, EventAction } from "@/features/activities/types";

import type { Task } from "@/features/tasks/types";
import { computeTaskAnalytics } from "@/lib/analytics";
import { getRequestTimeZone } from "@/lib/server/timezone";
import { analyzeProjectHealth } from "@/features/ai/server/project-health";

import { DATABASE_ID, MEMBERS_ID, PROJECTS_ID, TASKS_ID } from "@/config";
import type { Member } from "@/features/members/types";
import { createAdminClient } from "@/lib/appwrite";
import { sessionMiddleware } from "@/lib/session-middleware";
import { requireWorkspace } from "@/lib/server/access";
import {
  listProjectMemberships,
  loadAccess,
  loadProjectAccess,
  requireProjectPermission,
  setProjectRole,
  requireWorkspacePermission,
} from "@/lib/server/authz";
import {
  effectiveProjectRole,
  effectiveWorkspaceRole,
  PROJECT_ROLE_PERMISSIONS,
  ProjectPermission,
  ProjectRole,
  WorkspacePermission,
  WorkspaceRole,
} from "@/lib/rbac";
import { deleteProjectCascade } from "@/lib/server/cascade";
import { getDocumentOrNull, getUserSummaries, listAllDocuments } from "@/lib/server/documents";
import { ApiError, badRequest, notFound } from "@/lib/server/errors";
import { resolveImageField } from "@/lib/server/uploads";

import { createProjectSchema, updateProjectSchema } from "../schemas";

import { Project } from "../types";

/** Retry a project write without `isPrivate` if the attribute is not migrated yet. */
async function writeProject<T>(payload: Record<string, unknown>, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (!("isPrivate" in payload) || !/isprivate/i.test((error as { message?: string })?.message ?? "")) throw error;
    if (payload.isPrivate === true) {
      throw new ApiError(409, "Private projects are not available on this server yet (projects.isPrivate attribute missing).");
    }
    delete payload.isPrivate;
    return write();
  }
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

      const access = await loadAccess(databases, workspaceId, user.$id);
      requireWorkspacePermission(access, WorkspacePermission.CREATE_PROJECT, "Viewers cannot create projects");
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

      // The creator administers the project they made. (Workspace owners and
      // admins already do, implicitly.)
      if (access.role === WorkspaceRole.MEMBER) {
        await setProjectRole(databases, project, access.member, ProjectRole.ADMIN).catch((error) => {
          console.warn("[rbac] Could not record the creator as project admin:", error instanceof Error ? error.message : error);
        });
      }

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

      const access = await loadAccess(databases, workspaceId, user.$id);

      // Private projects the caller cannot see are left out entirely.
      const projects = (await listAllDocuments<Project>(databases, PROJECTS_ID, [
        Query.equal("workspaceId", workspaceId),
        Query.orderDesc("$createdAt"),
      ])).filter((p) => access.projectRole(p) !== null);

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

      const { project } = await loadProjectAccess(databases, projectId, user.$id);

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
      const { name, image, isPrivate } = c.req.valid("form");

      const { project: existingProject, access } = await loadProjectAccess(databases, projectId, user.$id);
      requireProjectPermission(access, existingProject, ProjectPermission.EDIT_SETTINGS, "Only project admins can edit project settings");

      const imageUrl = await resolveImageField(storage, image, existingProject.imageUrl);

      const update: Record<string, unknown> = {};
      if (name !== undefined) update.name = name;
      if (imageUrl !== undefined) update.imageUrl = imageUrl;
      if (isPrivate !== undefined) update.isPrivate = isPrivate;
      if (Object.keys(update).length === 0) throw badRequest("No changes were provided");

      const project = await writeProject(update, () =>
        databases.updateDocument<Project>(DATABASE_ID, PROJECTS_ID, projectId, update),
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

      const { project: existingProject, access } = await loadProjectAccess(databases, projectId, user.$id);

      // Deleting a project removes every story, comment and notification in
      // it and cannot be undone, so it is admin-only, like deleting a
      // workspace. Renaming a project stays open to members.
      requireWorkspacePermission(access, WorkspacePermission.DELETE_PROJECTS, "Only workspace admins can delete projects");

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

      const { project, access } = await loadProjectAccess(databases, projectId, user.$id);
      requireProjectPermission(access, project, ProjectPermission.VIEW_ANALYTICS);
      const member = access.member;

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

      // The project must belong to the requested workspace, so a projectId
      // alone can never cross workspace boundaries; private projects 404.
      const { project, access } = await loadProjectAccess(databases, projectId, user.$id);
      if (project.workspaceId !== workspaceId) throw notFound("Project not found");
      requireProjectPermission(access, project, ProjectPermission.VIEW_ANALYTICS);

      const health = await analyzeProjectHealth(databases, workspaceId, projectId, {
        timeZone: getRequestTimeZone(c),
      });

      return c.json({ data: health });
    }
  )
  .get("/:projectId/access", sessionMiddleware, async (c) => {
    // What the caller may do in this project (for the UI; the server still
    // checks every request).
    const { project, access, role } = await loadProjectAccess(c.get("databases"), c.req.param("projectId"), c.get("user").$id);
    return c.json({
      data: {
        projectId: project.$id,
        workspaceRole: access.role,
        role,
        permissions: PROJECT_ROLE_PERMISSIONS[role],
        canDeleteProject: access.can(WorkspacePermission.DELETE_PROJECTS),
      },
    });
  })
  .get("/:projectId/members", sessionMiddleware, async (c) => {
    const databases = c.get("databases");
    const { project, access } = await loadProjectAccess(databases, c.req.param("projectId"), c.get("user").$id);
    requireProjectPermission(access, project, ProjectPermission.VIEW);

    const [members, explicit] = await Promise.all([
      listAllDocuments<Member>(databases, MEMBERS_ID, [Query.equal("workspaceId", project.workspaceId)]),
      listProjectMemberships(databases, [Query.equal("projectId", project.$id)]),
    ]);
    const explicitByMember = new Map(explicit.map((pm) => [pm.memberId, pm.role]));
    const { users } = await createAdminClient();
    const names = await getUserSummaries(users, members.map((m) => m.userId));

    const rows = members
      .map((m) => {
        const workspaceRole = effectiveWorkspaceRole(m, access.workspace, access.hasStoredOwner);
        const explicitRole = explicitByMember.get(m.$id) ?? null;
        const role = effectiveProjectRole({ workspaceRole, projectRole: explicitRole, isPrivate: project.isPrivate });
        const source =
          workspaceRole === WorkspaceRole.OWNER || workspaceRole === WorkspaceRole.ADMIN
            ? "workspace-admin"
            : explicitRole
              ? "project"
              : role
                ? "workspace"
                : "none";
        return {
          memberId: m.$id,
          name: names.get(m.userId)?.name ?? "Unknown user",
          email: names.get(m.userId)?.email ?? "",
          workspaceRole,
          explicitRole,
          role,
          source,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return c.json({
      data: {
        isPrivate: !!project.isPrivate,
        canManage: access.canInProject(project, ProjectPermission.MANAGE_MEMBERS),
        members: rows,
      },
    });
  })
  .put(
    "/:projectId/members/:memberId",
    sessionMiddleware,
    zValidator("json", z.object({ role: z.enum([ProjectRole.ADMIN, ProjectRole.MEMBER, ProjectRole.VIEWER]).nullable() }).strict()),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { role } = c.req.valid("json");
      const { project, access } = await loadProjectAccess(databases, c.req.param("projectId"), user.$id);
      requireProjectPermission(access, project, ProjectPermission.MANAGE_MEMBERS, "Only project admins can change project roles");

      const target = await getDocumentOrNull<Member>(databases, MEMBERS_ID, c.req.param("memberId"));
      // A member of another workspace is reported as not found here.
      if (!target || target.workspaceId !== project.workspaceId) throw notFound("Member not found");

      const targetWorkspaceRole = effectiveWorkspaceRole(target, access.workspace, access.hasStoredOwner);
      if (targetWorkspaceRole === WorkspaceRole.OWNER || targetWorkspaceRole === WorkspaceRole.ADMIN) {
        throw badRequest("Workspace owners and admins administer every project; their project role cannot be changed.");
      }
      // Project admins manage roles below their own level, and cannot raise themselves.
      if (target.$id === access.member.$id && role === ProjectRole.ADMIN && access.projectRole(project) !== ProjectRole.ADMIN) {
        throw badRequest("You cannot give yourself a higher project role");
      }

      try {
        await setProjectRole(databases, project, target, role);
      } catch (error) {
        if ((error as { code?: number }).code === 404) {
          throw new ApiError(503, "Project roles are not set up on this server yet (projectMembers collection missing).");
        }
        throw error;
      }

      await createActivity({
        databases,
        workspaceId: project.workspaceId,
        projectId: project.$id,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.MEMBERS,
        action: EventAction.ROLE_CHANGED,
        entityType: "member",
        entityId: target.$id,
        entityName: project.name,
        description: role ? `Project role set to ${role}` : "Project role reset to the workspace default",
      });

      return c.json({ data: { memberId: target.$id, role } });
    },
  );

export default app;
