import { TaskStatus } from "@/features/tasks/types";
import { diffDateKeys, toDateKey, todayKey } from "@/lib/dates";
import { DEFAULT_ESTIMATE } from "@/lib/story-scales";

/**
 * ─── CANONICAL TASK 1 WORKLOAD ENGINE ─────────────────────────────
 *
 * This is the SINGLE source of truth for workload scoring in the app.
 * It is used by:
 *   - the `getMembersWithWorkload` AI tool (Task 1 fair assignment),
 *   - the Project Health engine (`src/features/ai/server/project-health.ts`), and
 *   - the insight engines (bottlenecks, change impact, handover).
 *
 * It is a pure module (no server imports) so every caller, including unit
 * tests, uses exactly the same formula.
 *
 * Do NOT duplicate this formula anywhere else.
 */

/**
 * Default estimate applied to unestimated stories (Task 1 convention:
 * MEDIUM). `weight` is the story's estimate in points; priority is a
 * separate field and does not affect workload (src/lib/story-scales.ts).
 */
export const DEFAULT_TASK_WEIGHT = DEFAULT_ESTIMATE;

/** Deadline window used by Task 1 (and Project Health): tasks due within 3 days. */
export const DUE_SOON_DAYS = 3;

/** Task 1 workload level that counts as an "overloaded" member. */
export const OVERLOADED_WORKLOAD_LEVEL = "High";

/** Task 1 workload level boundaries (score thresholds). */
export const WORKLOAD_LEVEL_MEDIUM_THRESHOLD = 15;
export const WORKLOAD_LEVEL_HIGH_THRESHOLD = 35;

export interface WorkloadTaskInput {
  status: TaskStatus;
  dueDate?: string;
  weight?: number;
};

export interface WorkloadScore {
  activeTasks: number;
  activeWeight: number;
  overdueTasks: number;
  upcomingDeadlineTasks: number;
  workloadScore: number;
  workloadLevel: "Low" | "Medium" | "High";
};

/**
 * Compute a deterministic workload score for a member based on their active tasks.
 *
 * Formula:
 *   baseWeight       = sum of (task.weight ?? 3) for all active tasks
 *   overduePenalty    = overdueCount * 4
 *   deadlinePressure  = count of tasks due within 3 days * 2
 *   taskCountFactor   = activeCount * 0.5  (mild penalty for juggling many tasks)
 *
 *   workloadScore = baseWeight + overduePenalty + deadlinePressure + taskCountFactor
 *
 * Thresholds (workload levels), applied to the exact (unrounded) score:
 *   Low    : score <  15
 *   Medium : score >= 15 and < 35
 *   High   : score >= 35   (an "overloaded" member for Project Health)
 *
 * The returned workloadScore is rounded to one decimal place for display.
 * The formula is documented in docs/WORKLOAD_SCORING.md (POT-01).
 *
 * Deadline model (single deadline concept for the whole app):
 *   overdue            = due date before "today"
 *   upcomingDeadline   = due within the next 3 days (today .. today + 3d)
 * Days are calendar days in the user's timezone (POT-02); a story due today
 * is upcoming, not overdue.
 *
 * @param tasks    Tasks belonging to a single member (any status; DONE is ignored).
 * @param now      Centralised reference time so one analysis is internally consistent.
 * @param timeZone The user's IANA timezone, used to decide what "today" is.
 */
export function computeWorkloadScore(
  tasks: WorkloadTaskInput[],
  now: Date = new Date(),
  timeZone: string = "UTC",
): WorkloadScore {
  const today = todayKey(timeZone, now);

  const activeTasks = tasks.filter(
    (t) => t.status !== TaskStatus.DONE
  );

  let activeWeight = 0;
  let overdueTasks = 0;
  let upcomingDeadlineTasks = 0;

  for (const task of activeTasks) {
    const weight = task.weight ?? DEFAULT_TASK_WEIGHT; // default weight for unweighted tasks
    activeWeight += weight;

    const dueKey = toDateKey(task.dueDate);
    if (dueKey) {
      const days = diffDateKeys(dueKey, today);
      if (days < 0) {
        overdueTasks++;
      } else if (days <= DUE_SOON_DAYS) {
        upcomingDeadlineTasks++;
      }
    }
  }

  const overduePenalty = overdueTasks * 4;
  const deadlinePressure = upcomingDeadlineTasks * 2;
  const taskCountFactor = activeTasks.length * 0.5;

  // BUG-11: classify on the exact score. Rounding first turned 34.5 into 35
  // and flagged a member as overloaded who is below the threshold.
  const rawScore = activeWeight + overduePenalty + deadlinePressure + taskCountFactor;
  const workloadScore = Math.round(rawScore * 10) / 10;

  let workloadLevel: "Low" | "Medium" | "High";
  if (rawScore < WORKLOAD_LEVEL_MEDIUM_THRESHOLD) {
    workloadLevel = "Low";
  } else if (rawScore < WORKLOAD_LEVEL_HIGH_THRESHOLD) {
    workloadLevel = "Medium";
  } else {
    workloadLevel = "High";
  }

  return {
    activeTasks: activeTasks.length,
    activeWeight,
    overdueTasks,
    upcomingDeadlineTasks,
    workloadScore,
    workloadLevel,
  };
}
