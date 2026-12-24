import "server-only";

import { Query, type Databases } from "node-appwrite";

import { ACTIVITIES_ID, COMMENTS_ID, MEMBERS_ID, TASKS_ID } from "@/config";
import type { Activity } from "@/features/activities/types";
import type { Comment } from "@/features/comments/types";
import type { Member } from "@/features/members/types";
import type { Task } from "@/features/tasks/types";
import { createAdminClient } from "@/lib/appwrite";
import { getDocumentsByIds, getUserSummaries, listAllDocuments, MAX_QUERY_VALUES } from "@/lib/server/documents";
import type { DependencyEdge } from "@/features/dependencies/lib/graph";
import { listWorkspaceDependencies } from "@/features/dependencies/server/service";

import { statusChangeFromActivity, type InsightTask, type StatusChange } from "../lib/flow";
import type { InsightComment } from "../lib/handover";

/** How far back status history is read. Older entries rarely matter for flow. */
export const HISTORY_DAYS = 180;

export interface InsightContext {
  tasks: InsightTask[];
  /** Recorded dependency edges touching the stories in scope. */
  dependencies: DependencyEdge[];
  /**
   * Stories outside the scope (e.g. another project) that are on the other
   * end of a dependency. Used to name blockers, never counted as scope.
   */
  contextTasks: InsightTask[];
  members: Member[];
  memberNames: Map<string, string>;
  statusChanges: StatusChange[];
}

export const toInsightTask = (task: Task): InsightTask => ({
  id: task.$id,
  name: task.name,
  status: task.status,
  assigneeId: task.assigneeId,
  projectId: task.projectId,
  dueDate: task.dueDate ?? null,
  weight: typeof task.weight === "number" ? task.weight : null,
  priority: task.priority ?? null,
  createdAt: task.$createdAt,
  updatedAt: task.$updatedAt,
});

/**
 * Load everything the insight engines need for a workspace (optionally one
 * project). All reads use the caller's session client, so Appwrite
 * permissions apply on top of the membership check done by the route.
 */
export async function loadInsightContext(
  databases: Databases,
  workspaceId: string,
  options: {
    projectId?: string;
    now?: Date;
    withHistory?: boolean;
    /** Private projects the caller cannot see: their stories and links are left out. */
    hiddenProjectIds?: Set<string>;
  } = {},
): Promise<InsightContext> {
  const taskQueries = [Query.equal("workspaceId", workspaceId)];
  if (options.projectId) taskQueries.push(Query.equal("projectId", options.projectId));

  const since = new Date((options.now ?? new Date()).getTime() - HISTORY_DAYS * 86_400_000).toISOString();

  const [taskDocs, members, activities, allEdges] = await Promise.all([
    listAllDocuments<Task>(databases, TASKS_ID, taskQueries),
    listAllDocuments<Member>(databases, MEMBERS_ID, [Query.equal("workspaceId", workspaceId)]),
    options.withHistory === false
      ? Promise.resolve([] as Activity[])
      : listAllDocuments<Activity>(databases, ACTIVITIES_ID, [
          Query.equal("workspaceId", workspaceId),
          Query.equal("entityType", "task"),
          Query.greaterThanEqual("$createdAt", since),
        ]),
    listWorkspaceDependencies(databases, workspaceId),
  ]);

  const { users } = await createAdminClient();
  const names = await getUserSummaries(users, members.map((m) => m.userId));
  const memberNames = new Map(members.map((m) => [m.$id, names.get(m.userId)?.name ?? "Unknown user"]));

  const hidden = options.hiddenProjectIds ?? new Set<string>();
  const visibleTasks = taskDocs.filter((t) => !hidden.has(t.projectId));
  const taskIds = new Set(visibleTasks.map((t) => t.$id));
  const statusChanges = activities
    .map(statusChangeFromActivity)
    .filter((c): c is StatusChange => !!c && taskIds.has(c.taskId));

  const edges: DependencyEdge[] = allEdges
    .filter((e) => taskIds.has(e.blockerId) || taskIds.has(e.blockedId))
    .map((e) => ({ blockerId: e.blockerId, blockedId: e.blockedId }));
  const outside = Array.from(new Set(edges.flatMap((e) => [e.blockerId, e.blockedId]))).filter((id) => !taskIds.has(id));
  const contextDocs = (await getDocumentsByIds<Task>(databases, TASKS_ID, outside)).filter(
    (t) => t.workspaceId === workspaceId && !hidden.has(t.projectId),
  );
  const contextIds = new Set(contextDocs.map((t) => t.$id));
  // A link to a story the caller cannot see is left out (its existence is not revealed).
  const visibleEdges = edges.filter((e) => (taskIds.has(e.blockerId) || contextIds.has(e.blockerId)) && (taskIds.has(e.blockedId) || contextIds.has(e.blockedId)));

  return {
    tasks: visibleTasks.map(toInsightTask),
    dependencies: visibleEdges,
    contextTasks: contextDocs.map(toInsightTask),
    members,
    memberNames,
    statusChanges,
  };
}

/** Comments on the given stories, read in batches (Appwrite allows 100 values per query). */
export async function loadCommentsForTasks(databases: Databases, workspaceId: string, taskIds: string[]): Promise<InsightComment[]> {
  const comments: Comment[] = [];
  for (let i = 0; i < taskIds.length; i += MAX_QUERY_VALUES) {
    const batch = taskIds.slice(i, i + MAX_QUERY_VALUES);
    comments.push(
      ...(await listAllDocuments<Comment>(databases, COMMENTS_ID, [
        Query.equal("workspaceId", workspaceId),
        Query.equal("taskId", batch),
      ])),
    );
  }
  return comments.map((c) => ({
    id: c.$id,
    taskId: c.taskId,
    authorId: c.authorId,
    authorName: c.authorName,
    content: c.content,
    parentCommentId: c.parentCommentId ?? null,
    createdAt: c.$createdAt,
  }));
}
