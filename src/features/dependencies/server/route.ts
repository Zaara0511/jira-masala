import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

import { DATABASE_ID, DEPENDENCIES_ID, MEMBERS_ID, PROJECTS_ID, TASKS_ID } from "@/config";
import { createActivity } from "@/features/activities/server/service";
import { EventAction, EventCategory } from "@/features/activities/types";
import type { Member } from "@/features/members/types";
import type { Project } from "@/features/projects/types";
import type { Task } from "@/features/tasks/types";
import { createAdminClient } from "@/lib/appwrite";
import { sessionMiddleware } from "@/lib/session-middleware";
import { requireProjectInWorkspace } from "@/lib/server/access";
import { hiddenProjectIds, loadAccess, loadTaskAccess, requireProjectPermission } from "@/lib/server/authz";
import { ProjectPermission } from "@/lib/rbac";
import { Query, type Databases } from "node-appwrite";
import { getDocumentOrNull, getDocumentsByIds, getUserSummaries, listAllDocuments } from "@/lib/server/documents";
import { ApiError, badRequest, conflict, isAppwriteConflict, notFound } from "@/lib/server/errors";
import { isTerminal } from "@/lib/story-scales";

import { buildGraph, cyclePath, findCycle, validateNewEdge } from "../lib/graph";
import type { Dependency, RelatedStory, StoryDependencies } from "../types";
import {
  dependencyDocumentId,
  isMissingCollection,
  listDependenciesForTasks,
  listWorkspaceDependencies,
} from "./service";

/**
 * Story dependencies API.
 *
 * Rules (each covered by tests in tests/api/dependencies.test.ts):
 *  - 401 without a session; 403 if not a member of the stories' workspace.
 *  - Both stories must be in the same workspace (400 otherwise; a story in
 *    another workspace is reported as "not found here", never described).
 *  - Stories in different projects of one workspace may be linked: real
 *    work crosses projects (e.g. a mobile story waiting on an API story).
 *  - No self links (400), no duplicates (409), no cycles (409, with the
 *    path that would close the loop).
 */

const notSetUp = () => new ApiError(503, "Story dependencies are not set up on this server yet.");

async function relatedStories(databases: Databases, edges: Dependency[], otherEnd: (d: Dependency) => string): Promise<RelatedStory[]> {
  const tasks = await getDocumentsByIds<Task>(databases, TASKS_ID, edges.map(otherEnd));
  const taskById = new Map(tasks.map((t) => [t.$id, t]));
  const [projects, members] = await Promise.all([
    getDocumentsByIds<Project>(databases, PROJECTS_ID, tasks.map((t) => t.projectId)),
    getDocumentsByIds<Member>(databases, MEMBERS_ID, tasks.map((t) => t.assigneeId)),
  ]);
  const { users } = await createAdminClient();
  const names = await getUserSummaries(users, members.map((m) => m.userId));
  const projectName = new Map(projects.map((p) => [p.$id, p.name]));
  const assigneeName = new Map(members.map((m) => [m.$id, names.get(m.userId)?.name ?? null]));

  return edges
    .map((edge): RelatedStory | null => {
      const task = taskById.get(otherEnd(edge));
      if (!task) return null; // deleted story: the cascade removes the edge
      return {
        dependencyId: edge.$id,
        id: task.$id,
        name: task.name,
        status: task.status,
        dueDate: task.dueDate ?? null,
        projectId: task.projectId,
        projectName: projectName.get(task.projectId) ?? null,
        assigneeName: assigneeName.get(task.assigneeId) ?? null,
        done: isTerminal(task.status),
      };
    })
    .filter((r): r is RelatedStory => r !== null)
    .sort((a, b) => Number(a.done) - Number(b.done) || a.name.localeCompare(b.name));
}

const app = new Hono()
  .get("/", sessionMiddleware, zValidator("query", z.object({ taskId: z.string().trim().min(1) })), async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { taskId } = c.req.valid("query");

    const { task, project, access } = await loadTaskAccess(databases, taskId, user.$id);
    requireProjectPermission(access, project, ProjectPermission.VIEW_STORIES);
    const hidden = await hiddenProjectIds(databases, access);

    const edges = await listDependenciesForTasks(databases, task.workspaceId, [task.$id]);
    const [allBlockedBy, allBlocks] = await Promise.all([
      relatedStories(databases, edges.filter((e) => e.blockedId === task.$id), (e) => e.blockerId),
      relatedStories(databases, edges.filter((e) => e.blockerId === task.$id), (e) => e.blockedId),
    ]);
    // Stories in private projects the caller cannot see are not listed, but
    // an unfinished hidden blocker still makes this story blocked (counted).
    const visible = (s: RelatedStory) => !hidden.has(s.projectId);
    const hiddenOpenBlockers = allBlockedBy.filter((s) => !visible(s) && !s.done).length;
    const data: StoryDependencies & { hiddenOpenBlockers: number } = {
      blockedBy: allBlockedBy.filter(visible),
      blocks: allBlocks.filter(visible),
      isBlocked: allBlockedBy.some((s) => !s.done),
      hiddenOpenBlockers,
    };
    return c.json({ data });
  })
  .get(
    "/graph",
    sessionMiddleware,
    zValidator("query", z.object({ workspaceId: z.string().trim().min(1), projectId: z.string().trim().min(1).optional() })),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { workspaceId, projectId } = c.req.valid("query");

      const access = await loadAccess(databases, workspaceId, user.$id);
      const hidden = await hiddenProjectIds(databases, access);
      if (projectId) {
        await requireProjectInWorkspace(databases, projectId, workspaceId);
        if (hidden.has(projectId)) throw notFound("Project not found");
      }

      const all = (await listWorkspaceDependencies(databases, workspaceId)).filter(
        (e) => !hidden.has(e.blockerProjectId) && !hidden.has(e.blockedProjectId),
      );
      const edges = projectId ? all.filter((e) => e.blockerProjectId === projectId || e.blockedProjectId === projectId) : all;
      const tasks = await getDocumentsByIds<Task>(databases, TASKS_ID, edges.flatMap((e) => [e.blockerId, e.blockedId]));
      const taskById = new Map(tasks.filter((t) => t.workspaceId === workspaceId).map((t) => [t.$id, t]));
      const live = edges.filter((e) => taskById.has(e.blockerId) && taskById.has(e.blockedId));
      const projects = await getDocumentsByIds<Project>(databases, PROJECTS_ID, tasks.map((t) => t.projectId));
      const projectName = new Map(projects.map((p) => [p.$id, p.name]));

      // Layer = position in the chain (0 = nothing blocks it), for a
      // left-to-right / top-to-bottom drawing.
      const graph = buildGraph(live);
      const layer = new Map<string, number>();
      const order = Array.from(taskById.keys()).filter((id) => graph.blocks.has(id) || graph.blockedBy.has(id));
      const indegree = new Map(order.map((id) => [id, graph.blockedBy.get(id)?.size ?? 0]));
      const queue = order.filter((id) => indegree.get(id) === 0);
      queue.forEach((id) => layer.set(id, 0));
      while (queue.length) {
        const id = queue.shift()!;
        for (const next of Array.from(graph.blocks.get(id) ?? [])) {
          layer.set(next, Math.max(layer.get(next) ?? 0, (layer.get(id) ?? 0) + 1));
          indegree.set(next, (indegree.get(next) ?? 1) - 1);
          if (indegree.get(next) === 0) queue.push(next);
        }
      }

      const nodes = order.map((id) => {
        const t = taskById.get(id)!;
        const openBlockers = Array.from(graph.blockedBy.get(id) ?? []).filter((b) => !isTerminal(taskById.get(b)?.status)).length;
        return {
          id,
          name: t.name,
          status: t.status,
          dueDate: t.dueDate ?? null,
          projectId: t.projectId,
          projectName: projectName.get(t.projectId) ?? null,
          done: isTerminal(t.status),
          blocked: !isTerminal(t.status) && openBlockers > 0,
          openBlockers,
          layer: layer.get(id) ?? 0,
          outsideProject: !!projectId && t.projectId !== projectId,
        };
      });

      return c.json({
        data: {
          nodes,
          edges: live.map((e) => ({ id: e.$id, blockerId: e.blockerId, blockedId: e.blockedId })),
        },
      });
    },
  )
  .post(
    "/",
    sessionMiddleware,
    zValidator("json", z.object({ blockerId: z.string().trim().min(1), blockedId: z.string().trim().min(1) }).strict()),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { blockerId, blockedId } = c.req.valid("json");

      if (blockerId === blockedId) throw badRequest("A story cannot depend on itself");

      const { task: blocked, project: blockedProject, access } = await loadTaskAccess(databases, blockedId, user.$id);
      requireProjectPermission(access, blockedProject, ProjectPermission.MANAGE_DEPENDENCIES, "You cannot manage dependencies in this project");

      const blocker = await getDocumentOrNull<Task>(databases, TASKS_ID, blockerId);
      const hidden = await hiddenProjectIds(databases, access);
      // A blocker in another workspace, or in a private project the caller
      // cannot see, gets the same answer: nothing about it is revealed.
      if (!blocker || blocker.workspaceId !== blocked.workspaceId || hidden.has(blocker.projectId)) {
        throw badRequest("The blocking story is not in this workspace");
      }

      let edges: Dependency[];
      try {
        edges = await listWorkspaceDependenciesStrict(databases, blocked.workspaceId);
      } catch (error) {
        if (isMissingCollection(error)) throw notSetUp();
        throw error;
      }

      const problem = validateNewEdge(edges, blockerId, blockedId);
      if (problem === "duplicate") throw conflict(`"${blocked.name}" is already blocked by "${blocker.name}"`);
      if (problem === "cycle") {
        const path = cyclePath(edges, blockerId, blockedId) ?? [];
        const names = await getDocumentsByIds<Task>(databases, TASKS_ID, path);
        const nameOf = new Map(names.map((t) => [t.$id, t.name]));
        throw conflict(
          `That would create a loop: ${path.map((id) => `"${nameOf.get(id) ?? "a story"}"`).join(" blocks ")} already, so "${blocker.name}" cannot also wait for "${blocked.name}".`,
        );
      }

      let created: Dependency;
      try {
        created = await databases.createDocument<Dependency>(DATABASE_ID, DEPENDENCIES_ID, dependencyDocumentId(blockerId, blockedId), {
          workspaceId: blocked.workspaceId,
          blockerId,
          blockedId,
          blockerProjectId: blocker.projectId,
          blockedProjectId: blocked.projectId,
          createdBy: user.$id,
        });
      } catch (error) {
        // The deterministic ID makes a concurrent duplicate a 409 here.
        if (isAppwriteConflict(error)) throw conflict(`"${blocked.name}" is already blocked by "${blocker.name}"`);
        if (isMissingCollection(error)) throw notSetUp();
        throw error;
      }

      // Two opposite links created at the same moment can each pass the
      // check above. Re-read and undo ours if the graph now has a cycle.
      const after = await listWorkspaceDependenciesStrict(databases, blocked.workspaceId);
      const cycle = findCycle(after);
      if (cycle && cycle.includes(blockerId) && cycle.includes(blockedId)) {
        await databases.deleteDocument(DATABASE_ID, DEPENDENCIES_ID, created.$id).catch(() => undefined);
        throw conflict("Another change just linked these stories the other way. Refresh and try again.");
      }

      await createActivity({
        databases,
        workspaceId: blocked.workspaceId,
        projectId: blocked.projectId,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.TASKS,
        action: EventAction.UPDATED,
        entityType: "task",
        entityId: blocked.$id,
        entityName: blocked.name,
        description: `Marked as blocked by "${blocker.name}"`,
        metadata: JSON.stringify({ dependencyAdded: blockerId }),
      });

      return c.json({ data: created });
    },
  )
  .delete("/:dependencyId", sessionMiddleware, async (c) => {
    const databases = c.get("databases");
    const user = c.get("user");
    const { dependencyId } = c.req.param();

    let edge: Dependency | null;
    try {
      edge = await getDocumentOrNull<Dependency>(databases, DEPENDENCIES_ID, dependencyId);
    } catch (error) {
      if (isMissingCollection(error)) throw notSetUp();
      throw error;
    }
    if (!edge) throw notFound("Dependency not found");
    const access = await loadAccess(databases, edge.workspaceId, user.$id);
    const edgeProject =
      (await getDocumentOrNull<Project>(databases, PROJECTS_ID, edge.blockedProjectId)) ?? { $id: edge.blockedProjectId, isPrivate: false };
    requireProjectPermission(access, edgeProject, ProjectPermission.MANAGE_DEPENDENCIES, "You cannot manage dependencies in this project");

    await databases.deleteDocument(DATABASE_ID, DEPENDENCIES_ID, edge.$id);

    const blocked = await getDocumentOrNull<Task>(databases, TASKS_ID, edge.blockedId);
    if (blocked) {
      await createActivity({
        databases,
        workspaceId: edge.workspaceId,
        projectId: blocked.projectId,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.TASKS,
        action: EventAction.UPDATED,
        entityType: "task",
        entityId: blocked.$id,
        entityName: blocked.name,
        description: "Removed a blocking dependency",
        metadata: JSON.stringify({ dependencyRemoved: edge.blockerId }),
      });
    }

    return c.json({ data: { $id: edge.$id } });
  });

/** Writes must see the real graph: a missing collection is an error here, not "empty". */
function listWorkspaceDependenciesStrict(databases: Databases, workspaceId: string) {
  return listAllDocuments<Dependency>(databases, DEPENDENCIES_ID, [Query.equal("workspaceId", workspaceId)]);
}

export default app;
