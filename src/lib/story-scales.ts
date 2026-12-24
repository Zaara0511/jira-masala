import { TaskPriority, TaskStatus } from "@/features/tasks/types";
import { diffDateKeys, toDateKey, type DateKey } from "@/lib/dates";

/**
 * The one definition of a story's **estimate** and **priority**, used by
 * forms, badges, filters, analytics, insights and the AI.
 *
 * Before Phase 1 a single `weight` field meant size in the forms (1–13),
 * priority in the badges (1–5, "5 · Critical") and "high priority when >= 4"
 * in the health engine, with unweighted stories counted as 1 in one engine
 * and 3 in another. Now:
 *
 *  - **Estimate** = the stored `weight` attribute, in points. Nothing stored
 *    was reinterpreted: a value is still the same number, now consistently
 *    read as an effort estimate. Unestimated stories count as
 *    DEFAULT_ESTIMATE in workload (the existing workload convention).
 *  - **Priority** = a new optional `priority` attribute. Existing stories
 *    have none and read as NONE (neutral), never inferred from weight.
 */

/** Points offered in the forms (Fibonacci, as before). */
export const ESTIMATE_OPTIONS = [
  { value: 1, label: "1 · Trivial" },
  { value: 2, label: "2 · Small" },
  { value: 3, label: "3 · Medium" },
  { value: 5, label: "5 · Moderate" },
  { value: 8, label: "8 · Large" },
  { value: 13, label: "13 · Very large" },
] as const;

export const MIN_ESTIMATE = 1;
export const MAX_ESTIMATE = 13;

/** Workload counts an unestimated story as this many points. */
export const DEFAULT_ESTIMATE = 3;

export const estimateOf = (task: { weight?: number | null }): number =>
  typeof task.weight === "number" && task.weight > 0 ? task.weight : DEFAULT_ESTIMATE;

export const hasEstimate = (task: { weight?: number | null }) =>
  typeof task.weight === "number" && task.weight > 0;

export const PRIORITY_OPTIONS: Array<{ value: TaskPriority; label: string }> = [
  { value: TaskPriority.URGENT, label: "Urgent" },
  { value: TaskPriority.HIGH, label: "High" },
  { value: TaskPriority.MEDIUM, label: "Medium" },
  { value: TaskPriority.LOW, label: "Low" },
  { value: TaskPriority.NONE, label: "No priority" },
];

export const PRIORITY_LABEL: Record<TaskPriority, string> = Object.fromEntries(
  PRIORITY_OPTIONS.map((o) => [o.value, o.label]),
) as Record<TaskPriority, string>;

/** Higher = more important. Used for sorting and scoring. */
export const PRIORITY_RANK: Record<TaskPriority, number> = {
  [TaskPriority.URGENT]: 4,
  [TaskPriority.HIGH]: 3,
  [TaskPriority.MEDIUM]: 2,
  [TaskPriority.LOW]: 1,
  [TaskPriority.NONE]: 0,
};

const PRIORITIES = new Set<string>(Object.values(TaskPriority));

/** A story's priority; anything missing or unknown is NONE. */
export const priorityOf = (task: { priority?: string | null }): TaskPriority =>
  task.priority && PRIORITIES.has(task.priority) ? (task.priority as TaskPriority) : TaskPriority.NONE;

export const isHighPriority = (task: { priority?: string | null }) =>
  PRIORITY_RANK[priorityOf(task)] >= PRIORITY_RANK[TaskPriority.HIGH];

/**
 * Terminal statuses: work that is finished. The workflow has one (DONE);
 * keep every "is it finished?" check behind this function so a future
 * terminal status (e.g. CANCELLED) needs one change.
 */
export const TERMINAL_STATUSES: ReadonlySet<TaskStatus> = new Set([TaskStatus.DONE]);

export const isTerminal = (status: TaskStatus | string | null | undefined) =>
  !!status && TERMINAL_STATUSES.has(status as TaskStatus);

/**
 * Overdue = not finished and due before today. A finished story is never
 * overdue, whatever its due date (the date itself is kept for history).
 */
export function isOverdue(
  task: { status: TaskStatus | string; dueDate?: string | null },
  today: DateKey,
): boolean {
  if (isTerminal(task.status)) return false;
  const key = toDateKey(task.dueDate ?? undefined);
  return !!key && diffDateKeys(key, today) < 0;
}
