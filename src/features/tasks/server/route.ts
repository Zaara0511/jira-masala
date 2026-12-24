import { z } from "zod";
import { Hono } from "hono";
import { ID, Query, type Databases } from "node-appwrite";
import { zValidator } from "@hono/zod-validator";
import { createActivity } from "@/features/activities/server/service";
import { EventCategory, EventAction } from "@/features/activities/types";
import { createNotification } from "@/features/notifications/server/service";
import { NotificationType } from "@/features/notifications/types";

import { Member } from "@/features/members/types";
import { Project } from "@/features/projects/types";

import { createAdminClient } from "@/lib/appwrite";
import { sessionMiddleware } from "@/lib/session-middleware";
import {
  requireMemberInWorkspace,
  requireProjectInWorkspace,
  requireWorkspace,
} from "@/lib/server/access";
import {
  getDocumentOrNull,
  getDocumentsByIds,
  getUserSummaries,
  listAllDocuments,
  listDocumentsUpTo,
} from "@/lib/server/documents";
import { MAX_POSITION, MIN_POSITION, POSITION_STEP, planPosition, type Positioned } from "@/lib/positions";
import { badRequest, conflict, isAppwriteConflict, notFound } from "@/lib/server/errors";
import { toDateKey } from "@/lib/dates";
import { deleteTaskCascade } from "@/lib/server/cascade";
import {
  hiddenProjectIds,
  loadAccess,
  loadTaskAccess,
  memberProjectRole,
  requireProjectPermission,
  type AccessContext,
} from "@/lib/server/authz";
import { ProjectPermission } from "@/lib/rbac";
import { dependencySummaries, updateDependencyProjects } from "@/features/dependencies/server/service";
import { DATABASE_ID, EPICS_ENABLED, MEMBERS_ID, PROJECTS_ID, SPRINTS_ENABLED, TASKS_ID } from "@/config";

import { Task, TaskPriority, TaskStatus } from "../types";
import { createTaskSchema, updateTaskSchema } from "../schemas";
import { statusLabel, storiesCount } from "@/lib/activity-text";

/** Load a task and check that the current user may access it (404 / 403). */
/** The project must exist in the workspace and the assignee must be able to see it. */
async function requireAssignableMember(databases: Databases, access: AccessContext, project: Pick<Project, "$id" | "isPrivate">, assigneeId: string) {
  const assignee = await requireMemberInWorkspace(databases, assigneeId, access.workspaceId);
  if (!(await memberProjectRole(databases, access, project, assignee))) {
    throw badRequest("The assignee does not have access to this project");
  }
  return assignee;
}

/**
 * Attach `project` and `assignee` to each task. A story whose project or
 * assignee no longer exists gets `null` instead of failing the request
 * (legacy orphans from before BUG-03 was fixed).
 */
async function populateTasks(databases: Databases, tasks: Task[]) {
  if (tasks.length === 0) return [];

  const { users } = await createAdminClient();
  const [projects, members] = await Promise.all([
    getDocumentsByIds<Project>(databases, PROJECTS_ID, tasks.map((t) => t.projectId)),
    getDocumentsByIds<Member>(databases, MEMBERS_ID, tasks.map((t) => t.assigneeId)),
  ]);
  const [userSummaries, dependencies] = await Promise.all([
    getUserSummaries(users, members.map((m) => m.userId)),
    dependencySummaries(databases, tasks),
  ]);

  const projectById = new Map(projects.map((p) => [p.$id, p]));
  const assigneeById = new Map(
    members.map((m) => {
      const summary = userSummaries.get(m.userId) ?? { name: "Unknown user", email: "" };
      return [m.$id, { ...m, name: summary.name, email: summary.email }];
    }),
  );

  return tasks.map((task) => {
    const project = projectById.get(task.projectId);
    const assignee = assigneeById.get(task.assigneeId);
    return {
      ...task,
      // Never expose a project/member that belongs to a different workspace.
      project: project && project.workspaceId === task.workspaceId ? project : null,
      assignee: assignee && assignee.workspaceId === task.workspaceId ? assignee : null,
      dependencies: dependencies.get(task.$id) ?? { blockedBy: 0, openBlockers: 0, blocking: 0 },
    };
  });
}

/** Sortable columns of the stories list (server-side). */
const SORT_FIELDS = {
  createdAt: "$createdAt",
  name: "name",
  dueDate: "dueDate",
  status: "status",
  estimate: "weight",
} as const;

/** Upper bound for the unpaginated (board / calendar) list. */
export const MAX_UNPAGED_TASKS = 1000;
export const MAX_PAGE_SIZE = 100;

const listTasksQuerySchema = z.object({
  workspaceId: z.string().min(1),
  projectId: z.string().nullish(),
  assigneeId: z.string().nullish(),
  status: z.enum(TaskStatus).nullish(),
  search: z.string().trim().max(200).nullish(),
  /** A calendar day (YYYY-MM-DD or ISO); matches stories due that day. */
  dueDate: z.string().nullish(),
  /** Calendar range for the calendar view (inclusive day keys). */
  dueFrom: z.string().nullish(),
  dueTo: z.string().nullish(),
  /** Estimate: a point value, or "none" for unestimated ("unweighted" kept for old links). */
  weight: z.string().nullish(),
  priority: z.enum(TaskPriority).nullish(),
  /** An epic ID, or "none" for stories without an epic. Ignored when epics are off. */
  epicId: z.string().trim().max(36).nullish(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).optional(),
  sort: z.enum(["createdAt", "name", "dueDate", "status", "estimate"]).optional(),
  order: z.enum(["asc", "desc"]).optional(),
});

/**
 * Due dates are stored as UTC midnight of their calendar day; legacy values
 * round to the nearest UTC midnight (src/lib/dates.ts). So "due on day K"
 * is the half-open instant range [K - 12h, K + 12h).
 */
function dayRange(key: string) {
  const midnight = Date.parse(`${key}T00:00:00.000Z`);
  return {
    from: new Date(midnight - 12 * 3_600_000).toISOString(),
    to: new Date(midnight + 12 * 3_600_000).toISOString(),
  };
}

function buildTaskFilters(params: z.infer<typeof listTasksQuerySchema>): string[] {
  const queries = [Query.equal("workspaceId", params.workspaceId)];
  if (params.projectId) queries.push(Query.equal("projectId", params.projectId));
  if (params.status) queries.push(Query.equal("status", params.status));
  if (params.assigneeId) queries.push(Query.equal("assigneeId", params.assigneeId));
  if (params.search) queries.push(Query.search("name", params.search));
  // Without the epics setting the field may not exist: never query it.
  if (EPICS_ENABLED && params.epicId) {
    queries.push(params.epicId === "none" ? Query.isNull("epicId") : Query.equal("epicId", params.epicId));
  }

  if (params.weight && params.weight !== "all") {
    if (params.weight === "none" || params.weight === "unweighted") {
      queries.push(Query.isNull("weight"));
    } else {
      const points = Number(params.weight);
      if (!Number.isInteger(points)) throw badRequest("Invalid estimate filter");
      queries.push(Query.equal("weight", points));
    }
  }

  // "No priority" is stored as an empty value (never the string NONE).
  if (params.priority) {
    queries.push(params.priority === TaskPriority.NONE ? Query.isNull("priority") : Query.equal("priority", params.priority));
  }

  if (params.dueDate) {
    const key = toDateKey(params.dueDate);
    if (!key) throw badRequest("Invalid due date filter");
    const { from, to } = dayRange(key);
    queries.push(Query.greaterThanEqual("dueDate", from), Query.lessThan("dueDate", to));
  }
  if (params.dueFrom) {
    const key = toDateKey(params.dueFrom);
    if (!key) throw badRequest("Invalid date range");
    queries.push(Query.greaterThanEqual("dueDate", dayRange(key).from));
  }
  if (params.dueTo) {
    const key = toDateKey(params.dueTo);
    if (!key) throw badRequest("Invalid date range");
    queries.push(Query.lessThan("dueDate", dayRange(key).to));
  }
  return queries;
}

/**
 * Optional attributes added after the collection was created. If one is
 * missing in an Appwrite project (schema not migrated yet), the write is
 * retried without it instead of failing the whole save.
 */
const OPTIONAL_ATTRIBUTES = ["weight", "priority"] as const;

async function writeTolerantly<T>(payload: Record<string, unknown>, write: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await write();
    } catch (error: unknown) {
      const message = (error as { message?: string })?.message?.toLowerCase() ?? "";
      const missing = OPTIONAL_ATTRIBUTES.find((attr) => attr in payload && message.includes(attr));
      if (!missing || attempt >= OPTIONAL_ATTRIBUTES.length) throw error;
      console.warn(`Appwrite Tasks collection is missing the '${missing}' attribute; saving without it.`);
      delete payload[missing];
    }
  }
}


/**
 * Activity metadata for a story update. Status is always recorded (status
 * history depends on it); due date and assignee are added only when they
 * changed, which keeps the string short. Recording old and new due dates is
 * what will let planned-vs-delivered reporting be built later.
 */
export function changeMetadata(before: Task, after: Task) {
  const meta: Record<string, string | null> = {
    previousStatus: before.status,
    newStatus: after.status,
  };
  const beforeDue = toDateKey(before.dueDate);
  const afterDue = toDateKey(after.dueDate);
  if (beforeDue !== afterDue) {
    meta.previousDueDate = beforeDue;
    meta.newDueDate = afterDue;
  }
  if (before.assigneeId !== after.assigneeId) {
    meta.previousAssigneeId = before.assigneeId || null;
    meta.newAssigneeId = after.assigneeId || null;
  }
  return meta;
}

/** Backlog, Todo, In Progress, In Review, Done: the order of the workflow (and of the board). */
const STATUS_WORKFLOW_ORDER: TaskStatus[] = [
  TaskStatus.BACKLOG,
  TaskStatus.TODO,
  TaskStatus.IN_PROGRESS,
  TaskStatus.IN_REVIEW,
  TaskStatus.DONE,
];

/**
 * One page of stories sorted by status in workflow order (or its reverse),
 * correct across pages: count each status, then read only the slice of each
 * status group that falls on this page. Within a status, the stable id order.
 */
async function listPageInStatusOrder(databases: Databases, filters: string[], order: "asc" | "desc", limit: number, offset: number) {
  const statuses = order === "asc" ? STATUS_WORKFLOW_ORDER : [...STATUS_WORKFLOW_ORDER].reverse();
  const counts = await Promise.all(
    statuses.map(async (status) =>
      (await databases.listDocuments<Task>(DATABASE_ID, TASKS_ID, [...filters, Query.equal("status", status), Query.limit(1)])).total,
    ),
  );
  const documents: Task[] = [];
  let skip = offset;
  let remaining = limit;
  for (let i = 0; i < statuses.length && remaining > 0; i += 1) {
    if (skip >= counts[i]) {
      skip -= counts[i];
      continue;
    }
    const take = Math.min(remaining, counts[i] - skip);
    const slice = await databases.listDocuments<Task>(DATABASE_ID, TASKS_ID, [
      ...filters,
      Query.equal("status", statuses[i]),
      Query.orderAsc("$id"),
      Query.limit(take),
      Query.offset(skip),
    ]);
    documents.push(...slice.documents);
    remaining -= take;
    skip = 0;
  }
  return { documents, total: counts.reduce((a, b) => a + b, 0) };
}

/** Apply position changes from planPosition (renumbering), a few at a time. */
async function applyPositions(databases: Databases, changes: Positioned[]) {
  for (let i = 0; i < changes.length; i += 20) {
    await Promise.all(
      changes.slice(i, i + 20).map((c) => databases.updateDocument(DATABASE_ID, TASKS_ID, c.$id, { position: c.position })),
    );
  }
}

/** Every story in a Kanban column (workspace + status), including ones hidden from the caller. Positions only; never returned. */
async function listColumn(databases: Databases, workspaceId: string, status: TaskStatus, exceptId?: string): Promise<Positioned[]> {
  const docs = await listAllDocuments<Task>(databases, TASKS_ID, [
    Query.equal("workspaceId", workspaceId),
    Query.equal("status", status),
    ...(exceptId ? [Query.notEqual("$id", exceptId)] : []),
  ]);
  return docs.map((d) => ({ $id: d.$id, position: d.position }));
}

/** The position for a new story: after the highest card of its column; renumbers if the column is full. */
async function positionForNewStory(databases: Databases, workspaceId: string, status: TaskStatus): Promise<number> {
  const top = await databases.listDocuments<Task>(DATABASE_ID, TASKS_ID, [
    Query.equal("workspaceId", workspaceId),
    Query.equal("status", status),
    Query.orderDesc("position"),
    Query.limit(1),
  ]);
  const highest = top.documents[0]?.position;
  if (highest === undefined) return MIN_POSITION;
  if (highest + POSITION_STEP <= MAX_POSITION) return Math.max(highest + POSITION_STEP, MIN_POSITION);
  const plan = planPosition(await listColumn(databases, workspaceId, status), "__new__");
  await applyPositions(databases, plan.renumber);
  return plan.position;
}

const app = new Hono()
  .delete(
    "/:taskId",
    sessionMiddleware,
    async (c) => {
      const user = c.get("user");
      const databases = c.get("databases");
      const { taskId } = c.req.param();

      const { task, project, access } = await loadTaskAccess(databases, taskId, user.$id);
      // RBAC (Phase 2): deleting a story needs the story.delete permission,
      // which project admins (and workspace owners/admins) have. This
      // replaces the earlier "any member may delete" (POT-11).
      requireProjectPermission(access, project, ProjectPermission.DELETE_STORIES, "Only project admins can delete stories");

      // POT-09: the story's comments and notifications are removed with it.
      await deleteTaskCascade(databases, task.$id);

      await createActivity({
        databases,
        workspaceId: task.workspaceId,
        projectId: task.projectId,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.TASKS,
        action: EventAction.DELETED,
        entityType: "task",
        entityId: task.$id,
        entityName: task.name,
        description: "Story deleted"
      });

      return c.json({ data: { $id: task.$id } });
    }
  )
  .get(
    "/",
    sessionMiddleware,
    zValidator("query", listTasksQuerySchema),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const params = c.req.valid("query");

      const access = await loadAccess(databases, params.workspaceId, user.$id);

      const filters = buildTaskFilters(params);
      if (params.projectId) {
        const project = await getDocumentOrNull<Project>(databases, PROJECTS_ID, params.projectId);
        if (!project || project.workspaceId !== params.workspaceId || !access.projectRole(project)) {
          throw notFound("Project not found");
        }
      } else {
        // Workspace-wide lists never include private projects the caller cannot see.
        for (const hidden of Array.from(await hiddenProjectIds(databases, access))) {
          filters.push(Query.notEqual("projectId", hidden));
        }
      }
      const sortField = SORT_FIELDS[params.sort ?? "createdAt"];
      const ordering = [
        params.order === "asc" ? Query.orderAsc(sortField) : Query.orderDesc(sortField),
        // Tie-breaker: a stable total order, so pages never repeat or skip
        // stories that share a sort value.
        Query.orderAsc("$id"),
      ];

      let documents: Task[];
      let total: number;
      let truncated = false;

      if (params.limit !== undefined && params.sort === "status") {
        // QA-7: workflow order across pages (Appwrite would sort the stored text alphabetically).
        const page = await listPageInStatusOrder(databases, filters, params.order === "asc" ? "asc" : "desc", params.limit, params.offset ?? 0);
        documents = page.documents;
        total = page.total;
      } else if (params.limit !== undefined) {
        // Server-side page: only `limit` documents are read.
        const page = await databases.listDocuments<Task>(DATABASE_ID, TASKS_ID, [
          ...filters,
          ...ordering,
          Query.limit(params.limit),
          Query.offset(params.offset ?? 0),
        ]);
        documents = page.documents;
        total = page.total;
      } else {
        // Board and calendar views: bounded, never the whole collection.
        const result = await listDocumentsUpTo<Task>(databases, TASKS_ID, [...filters, ...ordering], MAX_UNPAGED_TASKS);
        documents = result.documents;
        total = result.total;
        truncated = result.truncated;
      }

      const populatedTasks = await populateTasks(databases, documents);

      return c.json({
        data: {
          total,
          documents: populatedTasks,
          limit: params.limit ?? null,
          offset: params.offset ?? 0,
          truncated,
        },
      });
    }
  )
  .post(
    "/",
    sessionMiddleware,
    zValidator("json", createTaskSchema),
    async (c) => {
      const user = c.get("user");
      const databases = c.get("databases");
      const {
        name,
        status,
        workspaceId,
        projectId,
        dueDate,
        assigneeId,
        description,
        weight,
        priority,
        requestId,
      } = c.req.valid("json");

      const access = await loadAccess(databases, workspaceId, user.$id);
      await requireWorkspace(databases, workspaceId);

      // BUG-05: replaying the same request returns the story created the
      // first time instead of creating a duplicate.
      if (requestId) {
        const existing = await getDocumentOrNull<Task>(databases, TASKS_ID, requestId);
        if (existing) {
          if (existing.workspaceId !== workspaceId) throw conflict("Request ID already used");
          return c.json({ data: existing });
        }
      }
      // BUG-01: references must belong to the same workspace.
      const targetProject = await requireProjectInWorkspace(databases, projectId, workspaceId);
      requireProjectPermission(access, targetProject, ProjectPermission.CREATE_STORIES, "You cannot create stories in this project");
      if (priority && priority !== TaskPriority.NONE) {
        requireProjectPermission(access, targetProject, ProjectPermission.PLAN_STORIES);
      }
      const assigneeMember = await requireAssignableMember(databases, access, targetProject, assigneeId);

      // QA-3: a new story goes after the highest card of its column (it used
      // orderAsc, i.e. the lowest, so new stories shared a position).
      const newPosition = await positionForNewStory(databases, workspaceId, status);

      const documentPayload: Record<string, unknown> = {
        name,
        status,
        workspaceId,
        projectId,
        dueDate,
        assigneeId,
        position: newPosition,
      };

      if (description) documentPayload.description = description;
      if (weight !== undefined && weight !== null) documentPayload.weight = weight;
      // "No priority" is stored as no value, so old and new stories agree.
      if (priority && priority !== TaskPriority.NONE) documentPayload.priority = priority;

      const documentId = requestId ?? ID.unique();
      const create = () =>
        databases.createDocument<Task>(DATABASE_ID, TASKS_ID, documentId, documentPayload);

      let task: Task;
      try {
        task = await writeTolerantly(documentPayload, create);
      } catch (error: unknown) {
        // Two identical requests raced: the document ID is unique, so the
        // loser gets a 409 from Appwrite and returns the winner's story.
        if (requestId && isAppwriteConflict(error)) {
          const existing = await getDocumentOrNull<Task>(databases, TASKS_ID, requestId);
          if (existing && existing.workspaceId === workspaceId) return c.json({ data: existing });
        }
        throw error;
      }

      await createActivity({
        databases,
        workspaceId,
        projectId,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.TASKS,
        action: EventAction.CREATED,
        entityType: "task",
        entityId: task.$id,
        entityName: task.name,
        description: "Story created"
      });

      if (assigneeMember.userId !== user.$id) {
        await createNotification({
          databases,
          recipientId: assigneeMember.userId,
          workspaceId,
          projectId,
          taskId: task.$id,
          actorId: user.$id,
          actorName: user.name,
          type: NotificationType.TASK_ASSIGNED,
          title: "Story assigned to you",
          message: `${user.name} assigned "${task.name}" to you.`,
          entityType: "task",
          entityId: task.$id,
          entityName: task.name,
        });
      }

      return c.json({ data: task });
    }
  )
  .patch(
    "/:taskId",
    sessionMiddleware,
    zValidator("json", updateTaskSchema),
    async (c) => {
      const user = c.get("user");
      const databases = c.get("databases");
      const {
        name,
        status,
        description,
        projectId,
        dueDate,
        assigneeId,
        weight,
        priority,
        workspaceId,
        expectedUpdatedAt,
      } = c.req.valid("json");
      const { taskId } = c.req.param();

      const { task: existingTask, project: currentProject, access } = await loadTaskAccess(databases, taskId, user.$id);

      // Field-level permissions (src/lib/rbac.ts): each kind of change needs
      // its own permission in the story's project.
      const need = (permission: ProjectPermission, message: string) => requireProjectPermission(access, currentProject, permission, message);
      if (name !== undefined || description !== undefined) need(ProjectPermission.EDIT_STORIES, "You cannot edit stories in this project");
      if (status !== undefined) need(ProjectPermission.CHANGE_STATUS, "You cannot change story status in this project");
      if (assigneeId !== undefined) need(ProjectPermission.ASSIGN_STORIES, "You cannot reassign stories in this project");
      if (dueDate !== undefined || weight !== undefined || priority !== undefined) {
        need(ProjectPermission.PLAN_STORIES, "You cannot change dates, priority or estimates in this project");
      }
      if (projectId !== undefined) need(ProjectPermission.EDIT_STORIES, "You cannot move stories out of this project");

      // POT-04: optimistic concurrency. Appwrite has no compare-and-set, so
      // this narrows (but cannot fully close) the lost-update window.
      if (
        expectedUpdatedAt &&
        Date.parse(expectedUpdatedAt) !== Date.parse(existingTask.$updatedAt)
      ) {
        throw conflict("This story was changed by someone else. Reload to see the latest version.");
      }

      if (workspaceId !== undefined && workspaceId !== existingTask.workspaceId) {
        throw badRequest("A story cannot be moved to another workspace");
      }

      // BUG-01: a PATCH must not introduce cross-workspace references either.
      let destination: Pick<Project, "$id" | "isPrivate"> = currentProject;
      if (projectId !== undefined && projectId !== existingTask.projectId) {
        destination = await requireProjectInWorkspace(databases, projectId, existingTask.workspaceId);
        requireProjectPermission(access, destination, ProjectPermission.CREATE_STORIES, "You cannot move stories into that project");
      }
      let newAssignee: Member | null = null;
      if (assigneeId !== undefined && assigneeId !== existingTask.assigneeId) {
        newAssignee = await requireAssignableMember(databases, access, destination, assigneeId);
      }

      const updatePayload: Record<string, unknown> = {};
      if (name !== undefined) updatePayload.name = name;
      if (status !== undefined) updatePayload.status = status;
      // A real status change moves the story to another column: place it last
      // there, so it never shares a position. Same status: position unchanged.
      if (status !== undefined && status !== existingTask.status) {
        updatePayload.position = await positionForNewStory(databases, existingTask.workspaceId, status);
      }
      if (projectId !== undefined) updatePayload.projectId = projectId;
      // Sprints and epics belong to one project: a story moved elsewhere
      // leaves them. (Only when set up; otherwise the fields may not exist.)
      const movedProject = projectId !== undefined && projectId !== existingTask.projectId;
      const grouping = existingTask as { sprintId?: string | null; epicId?: string | null };
      if (SPRINTS_ENABLED && movedProject && grouping.sprintId) updatePayload.sprintId = null;
      if (EPICS_ENABLED && movedProject && grouping.epicId) updatePayload.epicId = null;
      if (dueDate !== undefined) updatePayload.dueDate = dueDate;
      if (assigneeId !== undefined) updatePayload.assigneeId = assigneeId;
      if (description !== undefined) updatePayload.description = description;
      if (weight !== undefined) updatePayload.weight = weight;
      if (priority !== undefined) updatePayload.priority = priority === TaskPriority.NONE ? null : priority;

      if (Object.keys(updatePayload).length === 0) {
        throw badRequest("No changes were provided");
      }

      const task = await writeTolerantly(updatePayload, () =>
        databases.updateDocument<Task>(DATABASE_ID, TASKS_ID, taskId, updatePayload),
      );

      // Keep dependency edges pointing at the story's current project.
      if (existingTask.projectId !== task.projectId) {
        await updateDependencyProjects(databases, task);
      }

      const changeDescriptions = [];
      if (existingTask.status !== task.status) changeDescriptions.push(`Status changed from ${statusLabel(existingTask.status)} to ${statusLabel(task.status)}`);
      if (existingTask.assigneeId !== task.assigneeId) changeDescriptions.push(`Assignee changed`);
      if (toDateKey(existingTask.dueDate) !== toDateKey(task.dueDate)) changeDescriptions.push(`Due date changed from ${toDateKey(existingTask.dueDate) ?? "none"} to ${toDateKey(task.dueDate) ?? "none"}`);
      if (existingTask.name !== task.name) changeDescriptions.push(`Name changed`);

      const activityDescription = changeDescriptions.length > 0 ? changeDescriptions.join(", ") : "Story updated";

      await createActivity({
        databases,
        workspaceId: task.workspaceId,
        projectId: task.projectId,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.TASKS,
        action: EventAction.UPDATED,
        entityType: "task",
        entityId: task.$id,
        entityName: task.name,
        description: activityDescription,
        metadata: JSON.stringify(changeMetadata(existingTask, task))
      });

      const assigneeChanged = existingTask.assigneeId !== task.assigneeId && !!task.assigneeId;
      const statusChanged = existingTask.status !== task.status && !!task.assigneeId;

      if (assigneeChanged || statusChanged) {
        const recipient =
          newAssignee ?? (await getDocumentOrNull<Member>(databases, MEMBERS_ID, task.assigneeId));

        if (recipient && recipient.workspaceId === task.workspaceId && recipient.userId !== user.$id) {
          await createNotification({
            databases,
            recipientId: recipient.userId,
            workspaceId: task.workspaceId,
            projectId: task.projectId,
            taskId: task.$id,
            actorId: user.$id,
            actorName: user.name,
            type: assigneeChanged ? NotificationType.TASK_ASSIGNED : NotificationType.TASK_STATUS_CHANGED,
            title: assigneeChanged ? "Story assigned to you" : "Story status changed",
            message: assigneeChanged
              ? `${user.name} assigned "${task.name}" to you.`
              : `${user.name} changed status of "${task.name}" to ${statusLabel(task.status)}.`,
            entityType: "task",
            entityId: task.$id,
            entityName: task.name,
          });
        }
      }

      return c.json({ data: task });
    }
  )
  .get(
    "/:taskId",
    sessionMiddleware,
    async (c) => {
      const currentUser = c.get("user");
      const databases = c.get("databases");
      const { taskId } = c.req.param();

      const { task } = await loadTaskAccess(databases, taskId, currentUser.$id);
      const [populated] = await populateTasks(databases, [task]);

      return c.json({ data: populated });
    }
  )
  .post(
    "/bulk-update",
    sessionMiddleware,
    zValidator(
      "json",
      z.object({
        tasks: z.array(
          z.object({
            $id: z.string(),
            status: z.nativeEnum(TaskStatus),
            position: z.number().int().positive().min(1000).max(1_000_000),
          })
        ).min(1).max(100)
      })
    ),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { tasks } = c.req.valid("json");

      const tasksToUpdate = await getDocumentsByIds<Task>(databases, TASKS_ID, tasks.map((task) => task.$id));

      if (tasksToUpdate.length !== new Set(tasks.map((t) => t.$id)).size) {
        throw notFound("One or more stories were not found");
      }

      const workspaceIds = new Set(tasksToUpdate.map(task => task.workspaceId));
      if (workspaceIds.size !== 1) {
        throw badRequest("All stories must belong to the same workspace");
      }

      const workspaceId = workspaceIds.values().next().value as string;
      const access = await loadAccess(databases, workspaceId, user.$id);
      const projects = await getDocumentsByIds<Project>(databases, PROJECTS_ID, tasksToUpdate.map((t) => t.projectId));
      const projectById = new Map(projects.map((p) => [p.$id, p]));
      for (const t of tasksToUpdate) {
        const project = projectById.get(t.projectId) ?? { $id: t.projectId, isPrivate: false };
        // Hidden stories are reported as not found, like everywhere else.
        if (!access.projectRole(project)) throw notFound("One or more stories were not found");
        requireProjectPermission(access, project, ProjectPermission.CHANGE_STATUS, "You cannot move stories in this project");
      }

      const updatedTasks = await Promise.all(
        tasks.map(({ $id, status, position }) =>
          databases.updateDocument<Task>(DATABASE_ID, TASKS_ID, $id, { status, position })
        )
      );

      // Record each status change with the story id and both statuses, the
      // same shape as a single-story PATCH. Status history (time in review,
      // stalled work, the activity log per story) depends on it. A pure
      // reorder within a column is summarised in one entry as before.
      const before = new Map(tasksToUpdate.map((t) => [t.$id, t]));
      const statusChanges = updatedTasks.filter((t) => before.get(t.$id)?.status !== t.status);

      if (statusChanges.length === 0) {
        // G4: one entry per project, tagged with it, so a reorder inside a
        // private project follows that project's visibility.
        const countByProject = new Map<string, number>();
        for (const t of tasksToUpdate) countByProject.set(t.projectId, (countByProject.get(t.projectId) ?? 0) + 1);
        for (const [projectId, count] of Array.from(countByProject)) {
          await createActivity({
            databases,
            workspaceId,
            projectId,
            userId: user.$id,
            userName: user.name,
            userEmail: user.email,
            eventCategory: EventCategory.TASKS,
            action: EventAction.UPDATED,
            entityType: "task",
            description: `Reordered ${storiesCount(count)}`
          });
        }
      } else {
        await Promise.all(
          statusChanges.map((task) => {
            const previousStatus = before.get(task.$id)!.status;
            return createActivity({
              databases,
              workspaceId,
              projectId: task.projectId,
              userId: user.$id,
              userName: user.name,
              userEmail: user.email,
              eventCategory: EventCategory.TASKS,
              action: EventAction.STATUS_CHANGED,
              entityType: "task",
              entityId: task.$id,
              entityName: task.name,
              description: `Status changed from ${statusLabel(previousStatus)} to ${statusLabel(task.status)}`,
              metadata: JSON.stringify({ previousStatus, newStatus: task.status }),
            });
          })
        );
      }

      return c.json({ data: updatedTasks });
    }
  )
  // QA-4/5: move one card. The client names the visible cards it was dropped
  // between; the server places it against the whole column (cards hidden by
  // filters or private projects included) and renumbers only when there is
  // no room, so positions never repeat. Only the moved story is returned.
  .post(
    "/:taskId/move",
    sessionMiddleware,
    zValidator(
      "json",
      z.object({
        status: z.nativeEnum(TaskStatus),
        afterId: z.string().min(1).nullish(),
        beforeId: z.string().min(1).nullish(),
      })
    ),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { taskId } = c.req.param();
      const { status, afterId, beforeId } = c.req.valid("json");

      // Same checks as bulk-update: the story must be visible and movable by the caller.
      const { task, project, access } = await loadTaskAccess(databases, taskId, user.$id);
      requireProjectPermission(access, project, ProjectPermission.CHANGE_STATUS, "You cannot move stories in this project");

      // Neighbours must be stories the caller can see in this workspace;
      // anything else is "not found", so hidden stories are never confirmed.
      const anchorIds = Array.from(new Set([afterId, beforeId].filter((id): id is string => !!id && id !== taskId)));
      const anchors = await getDocumentsByIds<Task>(databases, TASKS_ID, anchorIds);
      if (anchors.length !== anchorIds.length) throw notFound("Story not found");
      const anchorProjects = new Map(
        (await getDocumentsByIds<Project>(databases, PROJECTS_ID, anchors.map((a) => a.projectId))).map((p) => [p.$id, p]),
      );
      for (const a of anchors) {
        const p = anchorProjects.get(a.projectId) ?? { $id: a.projectId, isPrivate: false };
        if (a.workspaceId !== task.workspaceId || !access.projectRole(p)) throw notFound("Story not found");
      }
      // A neighbour that has meanwhile left this column (moved by someone else) is ignored.
      const stillInColumn = (id?: string | null) => (id && anchors.find((a) => a.$id === id)?.status === status ? id : null);

      const column = await listColumn(databases, task.workspaceId, status, taskId);
      const plan = planPosition(column, taskId, { afterId: stillInColumn(afterId), beforeId: stillInColumn(beforeId) });
      await applyPositions(databases, plan.renumber);
      const updated = await databases.updateDocument<Task>(DATABASE_ID, TASKS_ID, taskId, { status, position: plan.position });

      if (task.status !== status) {
        await createActivity({
          databases,
          workspaceId: task.workspaceId,
          projectId: task.projectId,
          userId: user.$id,
          userName: user.name,
          userEmail: user.email,
          eventCategory: EventCategory.TASKS,
          action: EventAction.STATUS_CHANGED,
          entityType: "task",
          entityId: task.$id,
          entityName: task.name,
          description: `Status changed from ${statusLabel(task.status)} to ${statusLabel(status)}`,
          metadata: JSON.stringify({ previousStatus: task.status, newStatus: status }),
        });
      } else {
        await createActivity({
          databases,
          workspaceId: task.workspaceId,
          projectId: task.projectId,
          userId: user.$id,
          userName: user.name,
          userEmail: user.email,
          eventCategory: EventCategory.TASKS,
          action: EventAction.UPDATED,
          entityType: "task",
          description: `Reordered ${storiesCount(1)}`,
        });
      }

      return c.json({ data: updated });
    }
  )

export default app;
