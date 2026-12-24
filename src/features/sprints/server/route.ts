import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { ID, Query, type Databases } from "node-appwrite";

import { DATABASE_ID, SPRINTS_ENABLED, SPRINTS_ID, TASKS_ID } from "@/config";
import { createActivity } from "@/features/activities/server/service";
import { EventAction, EventCategory } from "@/features/activities/types";
import type { Task } from "@/features/tasks/types";
import { dateKeyToStorage, localDateToKey } from "@/lib/dates";
import { ProjectPermission } from "@/lib/rbac";
import { loadProjectAccess, requireProjectPermission, type AccessContext } from "@/lib/server/authz";
import { getDocumentOrNull, getDocumentsByIds, listAllDocuments } from "@/lib/server/documents";
import { badRequest, conflict, notFound } from "@/lib/server/errors";
import { sessionMiddleware } from "@/lib/session-middleware";

import { SprintStatus, sprintDatesError, sprintProgress, unfinishedStoryIds } from "../lib/sprints";
import { completeSprintSchema, createSprintSchema, sprintStoriesSchema, updateSprintSchema } from "../schemas";
import type { Sprint } from "../types";

/**
 * Sprints (optional feature: on only when NEXT_PUBLIC_APPWRITE_SPRINTS_ID is
 * set; otherwise every route here is 404 and nothing touches sprint fields).
 *
 * Permissions (existing project roles, checked here on every request):
 *   - see sprints:                      story.view        (viewers and up)
 *   - add or remove stories:            story.planning.edit (members and up)
 *   - create, edit, start, complete,
 *     delete a sprint:                  project.settings.edit (project admins)
 * A private project the caller cannot see is 404, as everywhere else.
 * One active sprint per project. Deleting a sprint never deletes stories.
 */

const MANAGE = "Only project admins can manage sprints";
const PLAN = "You cannot plan stories in this project";

type User = { $id: string; name: string; email: string };

async function loadSprint(databases: Databases, sprintId: string, userId: string) {
  const sprint = await getDocumentOrNull<Sprint>(databases, SPRINTS_ID, sprintId);
  if (!sprint) throw notFound("Sprint not found");
  // 404 (not 403) for a private project the caller cannot see.
  const { project, access } = await loadProjectAccess(databases, sprint.projectId, userId);
  return { sprint, project, access };
}

const activeSprints = (databases: Databases, projectId: string) =>
  databases.listDocuments<Sprint>(DATABASE_ID, SPRINTS_ID, [Query.equal("projectId", projectId), Query.equal("status", SprintStatus.ACTIVE), Query.limit(5)]);

const storiesOf = (databases: Databases, sprintId: string) => listAllDocuments<Task>(databases, TASKS_ID, [Query.equal("sprintId", sprintId)]);

async function setSprint(databases: Databases, taskIds: string[], sprintId: string | null) {
  for (const id of taskIds) await databases.updateDocument(DATABASE_ID, TASKS_ID, id, { sprintId });
}

async function log(databases: Databases, user: User, sprint: Sprint, action: string, description: string) {
  await createActivity({
    databases,
    workspaceId: sprint.workspaceId,
    projectId: sprint.projectId,
    userId: user.$id,
    userName: user.name,
    userEmail: user.email,
    eventCategory: EventCategory.SPRINTS,
    action,
    entityType: "sprint",
    entityId: sprint.$id,
    entityName: sprint.name,
    description,
  });
}

const requireManage = (access: AccessContext, project: { $id: string; isPrivate?: boolean }) =>
  requireProjectPermission(access, project, ProjectPermission.EDIT_SETTINGS, MANAGE);

const app = new Hono()
  // Feature switch: without its setting the feature does not exist.
  .use("*", async (c, next) => {
    if (!SPRINTS_ENABLED) return c.json({ error: "Not found" }, 404);
    await next();
  })
  .get("/", sessionMiddleware, zValidator("query", z.object({ projectId: z.string().trim().min(1).max(36) })), async (c) => {
    const databases = c.get("databases");
    const { projectId } = c.req.valid("query");
    const { project, access } = await loadProjectAccess(databases, projectId, c.get("user").$id);
    requireProjectPermission(access, project, ProjectPermission.VIEW_STORIES);

    const [sprints, stories] = await Promise.all([
      listAllDocuments<Sprint>(databases, SPRINTS_ID, [Query.equal("projectId", projectId)]),
      listAllDocuments<Task & { sprintId?: string | null }>(databases, TASKS_ID, [Query.equal("projectId", projectId), Query.isNotNull("sprintId")]),
    ]);
    const bySprint = new Map<string, Task[]>();
    for (const s of stories) if (s.sprintId) bySprint.set(s.sprintId, [...(bySprint.get(s.sprintId) ?? []), s]);
    return c.json({ data: { documents: sprints.map((s) => ({ ...s, progress: sprintProgress(bySprint.get(s.$id) ?? []) })) } });
  })
  .post("/", sessionMiddleware, zValidator("json", createSprintSchema), async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { projectId, name, startDate, endDate } = c.req.valid("json");
    const { project, access } = await loadProjectAccess(databases, projectId, user.$id);
    requireManage(access, project);
    const sprint = await databases.createDocument<Sprint>(DATABASE_ID, SPRINTS_ID, ID.unique(), {
      workspaceId: project.workspaceId,
      projectId,
      name,
      status: SprintStatus.PLANNED,
      ...(startDate ? { startDate: dateKeyToStorage(startDate) } : {}),
      ...(endDate ? { endDate: dateKeyToStorage(endDate) } : {}),
    });
    await log(databases, user, sprint, EventAction.CREATED, "Sprint created");
    return c.json({ data: sprint });
  })
  .patch("/:sprintId", sessionMiddleware, zValidator("json", updateSprintSchema), async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const body = c.req.valid("json");
    const { sprint, project, access } = await loadSprint(databases, c.req.param("sprintId"), user.$id);
    requireManage(access, project);
    if (sprint.status === SprintStatus.COMPLETED) throw conflict("A completed sprint cannot be changed");
    const key = (v: string | null | undefined) => (v ? v.slice(0, 10) : null);
    const start = body.startDate !== undefined ? body.startDate : key(sprint.startDate);
    const end = body.endDate !== undefined ? body.endDate : key(sprint.endDate);
    const datesError = sprintDatesError(start, end);
    if (datesError) throw badRequest(datesError);
    const payload: Record<string, unknown> = {};
    if (body.name !== undefined) payload.name = body.name;
    if (body.startDate !== undefined) payload.startDate = body.startDate ? dateKeyToStorage(body.startDate) : null;
    if (body.endDate !== undefined) payload.endDate = body.endDate ? dateKeyToStorage(body.endDate) : null;
    if (Object.keys(payload).length === 0) throw badRequest("No changes were provided");
    const updated = await databases.updateDocument<Sprint>(DATABASE_ID, SPRINTS_ID, sprint.$id, payload);
    await log(databases, user, updated, EventAction.UPDATED, "Sprint updated");
    return c.json({ data: updated });
  })
  .delete("/:sprintId", sessionMiddleware, async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { sprint, project, access } = await loadSprint(databases, c.req.param("sprintId"), user.$id);
    requireManage(access, project);
    // Stories first (they stay, outside any sprint), then the sprint.
    await setSprint(databases, (await storiesOf(databases, sprint.$id)).map((t) => t.$id), null);
    await databases.deleteDocument(DATABASE_ID, SPRINTS_ID, sprint.$id);
    await log(databases, user, sprint, EventAction.DELETED, "Sprint deleted; its stories were kept");
    return c.json({ data: { $id: sprint.$id } });
  })
  .post("/:sprintId/start", sessionMiddleware, async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { sprint, project, access } = await loadSprint(databases, c.req.param("sprintId"), user.$id);
    requireManage(access, project);
    if (sprint.status !== SprintStatus.PLANNED) throw conflict("Only a planned sprint can be started");
    if ((await activeSprints(databases, sprint.projectId)).total > 0) throw conflict("This project already has an active sprint. Complete it first.");
    const started = await databases.updateDocument<Sprint>(DATABASE_ID, SPRINTS_ID, sprint.$id, {
      status: SprintStatus.ACTIVE,
      ...(sprint.startDate ? {} : { startDate: dateKeyToStorage(localDateToKey(new Date())) }),
    });
    // Appwrite has no transactions: if another start won the race, undo ours.
    const actives = await activeSprints(databases, sprint.projectId);
    if (actives.total > 1) {
      await databases.updateDocument(DATABASE_ID, SPRINTS_ID, sprint.$id, { status: SprintStatus.PLANNED, startDate: sprint.startDate ?? null });
      throw conflict("This project already has an active sprint. Complete it first.");
    }
    await log(databases, user, started, "started", "Sprint started");
    return c.json({ data: started });
  })
  .post("/:sprintId/complete", sessionMiddleware, zValidator("json", completeSprintSchema), async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { moveTo, targetSprintId } = c.req.valid("json");
    const { sprint, project, access } = await loadSprint(databases, c.req.param("sprintId"), user.$id);
    requireManage(access, project);
    if (sprint.status !== SprintStatus.ACTIVE) throw conflict("Only the active sprint can be completed");

    let target: Sprint | null = null;
    if (moveTo === "sprint") {
      target = await getDocumentOrNull<Sprint>(databases, SPRINTS_ID, targetSprintId!);
      if (!target || target.projectId !== sprint.projectId || target.$id === sprint.$id || target.status !== SprintStatus.PLANNED) {
        throw badRequest("Choose a planned sprint in this project");
      }
    }
    const unfinished = unfinishedStoryIds(await storiesOf(databases, sprint.$id));
    await setSprint(databases, unfinished, target ? target.$id : null);
    const completed = await databases.updateDocument<Sprint>(DATABASE_ID, SPRINTS_ID, sprint.$id, {
      status: SprintStatus.COMPLETED,
      completedAt: new Date().toISOString(),
    });
    const where = target ? `moved to ${target.name}` : "moved out of the sprint";
    await log(databases, user, completed, "completed", `Sprint completed; ${unfinished.length} unfinished ${unfinished.length === 1 ? "story" : "stories"} ${where}`);
    return c.json({ data: { sprint: completed, moved: unfinished.length } });
  })
  .post("/:sprintId/stories", sessionMiddleware, zValidator("json", sprintStoriesSchema), async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { taskIds } = c.req.valid("json");
    const { sprint, project, access } = await loadSprint(databases, c.req.param("sprintId"), user.$id);
    requireProjectPermission(access, project, ProjectPermission.PLAN_STORIES, PLAN);
    if (sprint.status === SprintStatus.COMPLETED) throw conflict("A completed sprint cannot be changed");
    const tasks = await getDocumentsByIds<Task>(databases, TASKS_ID, taskIds);
    if (tasks.length !== taskIds.length || tasks.some((t) => t.projectId !== sprint.projectId)) {
      throw badRequest("Every story must belong to this sprint's project");
    }
    await setSprint(databases, taskIds, sprint.$id);
    return c.json({ data: { added: taskIds.length } });
  })
  .delete("/:sprintId/stories/:taskId", sessionMiddleware, async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { sprint, project, access } = await loadSprint(databases, c.req.param("sprintId"), user.$id);
    requireProjectPermission(access, project, ProjectPermission.PLAN_STORIES, PLAN);
    if (sprint.status === SprintStatus.COMPLETED) throw conflict("A completed sprint cannot be changed");
    const task = await getDocumentOrNull<Task & { sprintId?: string | null }>(databases, TASKS_ID, c.req.param("taskId"));
    if (!task || task.sprintId !== sprint.$id) throw notFound("Story not found in this sprint");
    await setSprint(databases, [task.$id], null);
    return c.json({ data: { $id: task.$id } });
  });

export default app;
