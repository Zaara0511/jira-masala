import { TaskStatus } from "@/features/tasks/types";

/**
 * Shared inputs for the insight engines (bottlenecks, change impact,
 * handover). Everything here is plain data so the engines stay pure and
 * testable without Appwrite.
 */

export interface InsightTask {
  id: string;
  name: string;
  status: TaskStatus;
  assigneeId: string;
  projectId: string;
  dueDate?: string | null;
  weight?: number | null;
  createdAt: string;
  updatedAt: string;
}

/** One recorded status transition, from the activity log. */
export interface StatusChange {
  taskId: string;
  from?: string;
  to: string;
  at: string;
}

/**
 * How we know when a story entered its current status:
 * - `history`: a recorded status change (exact),
 * - `created`: no change was ever recorded, so it has been in this status
 *   since it was created (exact, as long as activity logging was on),
 * - `updated`: history exists but not for the current status, so the last
 *   update time is used (approximate).
 */
export type TimeSource = "history" | "created" | "updated";

export interface StatusAge {
  since: string;
  days: number;
  source: TimeSource;
}

const MS_PER_DAY = 86_400_000;

/** Whole days between two instants (never negative). */
export function daysBetween(from: string | Date, to: Date): number {
  const start = typeof from === "string" ? new Date(from) : from;
  const diff = to.getTime() - start.getTime();
  return Number.isFinite(diff) && diff > 0 ? Math.floor(diff / MS_PER_DAY) : 0;
}

/** Index status changes by task, newest first. */
export function indexStatusChanges(changes: StatusChange[]): Map<string, StatusChange[]> {
  const byTask = new Map<string, StatusChange[]>();
  for (const change of changes) {
    if (!change.taskId || !change.to || change.from === change.to) continue;
    const list = byTask.get(change.taskId) ?? [];
    list.push(change);
    byTask.set(change.taskId, list);
  }
  for (const list of Array.from(byTask.values())) {
    list.sort((a, b) => b.at.localeCompare(a.at));
  }
  return byTask;
}

/** When did this story enter its current status, and how sure are we? */
export function statusAge(
  task: InsightTask,
  changesByTask: Map<string, StatusChange[]>,
  now: Date,
): StatusAge {
  const history = changesByTask.get(task.id);
  if (!history || history.length === 0) {
    return { since: task.createdAt, days: daysBetween(task.createdAt, now), source: "created" };
  }
  const entered = history.find((c) => c.to === task.status);
  if (entered) {
    return { since: entered.at, days: daysBetween(entered.at, now), source: "history" };
  }
  return { since: task.updatedAt, days: daysBetween(task.updatedAt, now), source: "updated" };
}

export const ACTIVE_STATUSES: TaskStatus[] = [
  TaskStatus.BACKLOG,
  TaskStatus.TODO,
  TaskStatus.IN_PROGRESS,
  TaskStatus.IN_REVIEW,
];

export const isOpen = (task: Pick<InsightTask, "status">) => task.status !== TaskStatus.DONE;

/** Parse the `metadata` JSON of a task activity into a status change. */
export function statusChangeFromActivity(activity: {
  entityId?: string | null;
  metadata?: string | null;
  $createdAt: string;
}): StatusChange | null {
  if (!activity.entityId || !activity.metadata) return null;
  try {
    const meta = JSON.parse(activity.metadata) as { previousStatus?: unknown; newStatus?: unknown };
    if (typeof meta.newStatus !== "string") return null;
    if (meta.previousStatus === meta.newStatus) return null;
    return {
      taskId: activity.entityId,
      from: typeof meta.previousStatus === "string" ? meta.previousStatus : undefined,
      to: meta.newStatus,
      at: activity.$createdAt,
    };
  } catch {
    return null;
  }
}
