import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { ID, Query, type Databases } from "node-appwrite";

import { DATABASE_ID, EPICS_ENABLED, EPICS_ID, TASKS_ID } from "@/config";
import { createActivity } from "@/features/activities/server/service";
import { EventAction, EventCategory } from "@/features/activities/types";
import type { Task } from "@/features/tasks/types";
import { ProjectPermission } from "@/lib/rbac";
import { loadProjectAccess, requireProjectPermission, type AccessContext } from "@/lib/server/authz";
import { getDocumentOrNull, getDocumentsByIds, listAllDocuments } from "@/lib/server/documents";
import { badRequest, notFound } from "@/lib/server/errors";
import { sessionMiddleware } from "@/lib/session-middleware";
import { storyProgress } from "@/lib/story-progress";

import { createEpicSchema, epicStoriesSchema, updateEpicSchema } from "../schemas";
import type { Epic } from "../types";

/**
 * Epics (optional feature: on only when NEXT_PUBLIC_APPWRITE_EPICS_ID is
 * set; otherwise every route here is 404 and nothing touches epic fields).
 *
 * An epic groups stories of one project, with a colour from a fixed palette.
 * Permissions (existing project roles, checked here on every request):
 *   - see epics:                     story.view          (viewers and up)
 *   - add or remove stories:         story.planning.edit (members and up)
 *   - create, edit, delete an epic:  project.settings.edit (project admins)
 * A private project the caller cannot see is 404. Deleting an epic never
 * deletes its stories: they are only ungrouped.
 */

const MANAGE = "Only project admins can manage epics";
const PLAN = "You cannot plan stories in this project";

type User = { $id: string; name: string; email: string };

async function loadEpic(databases: Databases, epicId: string, userId: string) {
  const epic = await getDocumentOrNull<Epic>(databases, EPICS_ID, epicId);
  if (!epic) throw notFound("Epic not found");
  const { project, access } = await loadProjectAccess(databases, epic.projectId, userId);
  return { epic, project, access };
}

async function setEpic(databases: Databases, taskIds: string[], epicId: string | null) {
  for (const id of taskIds) await databases.updateDocument(DATABASE_ID, TASKS_ID, id, { epicId });
}

async function log(databases: Databases, user: User, epic: Epic, action: string, description: string) {
  await createActivity({
    databases,
    workspaceId: epic.workspaceId,
    projectId: epic.projectId,
    userId: user.$id,
    userName: user.name,
    userEmail: user.email,
    eventCategory: EventCategory.EPICS,
    action,
    entityType: "epic",
    entityId: epic.$id,
    entityName: epic.name,
    description,
  });
}

const requireManage = (access: AccessContext, project: { $id: string; isPrivate?: boolean }) =>
  requireProjectPermission(access, project, ProjectPermission.EDIT_SETTINGS, MANAGE);

const app = new Hono()
  // Feature switch: without its setting the feature does not exist.
  .use("*", async (c, next) => {
    if (!EPICS_ENABLED) return c.json({ error: "Not found" }, 404);
    await next();
  })
  .get("/", sessionMiddleware, zValidator("query", z.object({ projectId: z.string().trim().min(1).max(36) })), async (c) => {
    const databases = c.get("databases");
    const { projectId } = c.req.valid("query");
    const { project, access } = await loadProjectAccess(databases, projectId, c.get("user").$id);
    requireProjectPermission(access, project, ProjectPermission.VIEW_STORIES);
    const [epics, stories] = await Promise.all([
      listAllDocuments<Epic>(databases, EPICS_ID, [Query.equal("projectId", projectId)]),
      listAllDocuments<Task & { epicId?: string | null }>(databases, TASKS_ID, [Query.equal("projectId", projectId), Query.isNotNull("epicId")]),
    ]);
    const byEpic = new Map<string, Task[]>();
    for (const s of stories) if (s.epicId) byEpic.set(s.epicId, [...(byEpic.get(s.epicId) ?? []), s]);
    return c.json({ data: { documents: epics.map((e) => ({ ...e, progress: storyProgress(byEpic.get(e.$id) ?? []) })) } });
  })
  .post("/", sessionMiddleware, zValidator("json", createEpicSchema), async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { projectId, name, color } = c.req.valid("json");
    const { project, access } = await loadProjectAccess(databases, projectId, user.$id);
    requireManage(access, project);
    const epic = await databases.createDocument<Epic>(DATABASE_ID, EPICS_ID, ID.unique(), { workspaceId: project.workspaceId, projectId, name, color });
    await log(databases, user, epic, EventAction.CREATED, "Epic created");
    return c.json({ data: epic });
  })
  .patch("/:epicId", sessionMiddleware, zValidator("json", updateEpicSchema), async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const body = c.req.valid("json");
    const { epic, project, access } = await loadEpic(databases, c.req.param("epicId"), user.$id);
    requireManage(access, project);
    const payload: Record<string, unknown> = {};
    if (body.name !== undefined) payload.name = body.name;
    if (body.color !== undefined) payload.color = body.color;
    if (Object.keys(payload).length === 0) throw badRequest("No changes were provided");
    const updated = await databases.updateDocument<Epic>(DATABASE_ID, EPICS_ID, epic.$id, payload);
    await log(databases, user, updated, EventAction.UPDATED, "Epic updated");
    return c.json({ data: updated });
  })
  .delete("/:epicId", sessionMiddleware, async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { epic, project, access } = await loadEpic(databases, c.req.param("epicId"), user.$id);
    requireManage(access, project);
    // Stories first (they stay, ungrouped), then the epic.
    const stories = await listAllDocuments<Task>(databases, TASKS_ID, [Query.equal("epicId", epic.$id)]);
    await setEpic(databases, stories.map((t) => t.$id), null);
    await databases.deleteDocument(DATABASE_ID, EPICS_ID, epic.$id);
    await log(databases, user, epic, EventAction.DELETED, "Epic deleted; its stories were kept");
    return c.json({ data: { $id: epic.$id } });
  })
  .post("/:epicId/stories", sessionMiddleware, zValidator("json", epicStoriesSchema), async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { taskIds } = c.req.valid("json");
    const { epic, project, access } = await loadEpic(databases, c.req.param("epicId"), user.$id);
    requireProjectPermission(access, project, ProjectPermission.PLAN_STORIES, PLAN);
    const tasks = await getDocumentsByIds<Task>(databases, TASKS_ID, taskIds);
    if (tasks.length !== taskIds.length || tasks.some((t) => t.projectId !== epic.projectId)) {
      throw badRequest("Every story must belong to this epic's project");
    }
    await setEpic(databases, taskIds, epic.$id);
    return c.json({ data: { added: taskIds.length } });
  })
  .delete("/:epicId/stories/:taskId", sessionMiddleware, async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { epic, project, access } = await loadEpic(databases, c.req.param("epicId"), user.$id);
    requireProjectPermission(access, project, ProjectPermission.PLAN_STORIES, PLAN);
    const task = await getDocumentOrNull<Task & { epicId?: string | null }>(databases, TASKS_ID, c.req.param("taskId"));
    if (!task || task.epicId !== epic.$id) throw notFound("Story not found in this epic");
    await setEpic(databases, [task.$id], null);
    return c.json({ data: { $id: task.$id } });
  });

export default app;
