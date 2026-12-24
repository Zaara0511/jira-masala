import { TaskStatus } from "@/features/tasks/types";

import { diffDateKeys, toDateKey, todayKey } from "./dates";

/**
 * Dashboard analytics (BUG-07).
 *
 * The cards are labelled "Total / Assigned / Completed / Overdue /
 * Incomplete stories", so each value is the CURRENT all-time count.
 * (They used to count only stories created this calendar month.)
 *
 * The small trend number next to each value keeps its original meaning:
 * stories in that category created this month minus those created last
 * month, with months taken in the viewer's timezone.
 */

export interface AnalyticsTask {
  status: TaskStatus | string;
  assigneeId?: string | null;
  dueDate?: string | null;
  $createdAt: string;
}

export interface TaskAnalytics {
  taskCount: number;
  taskDifference: number;
  assignedTaskCount: number;
  assignedTaskDifference: number;
  completedTaskCount: number;
  completedTaskDifference: number;
  incompleteTaskCount: number;
  incompleteTaskDifference: number;
  overdueTaskCount: number;
  overdueTaskDifference: number;
}

const monthKey = (dateKey: string) => dateKey.slice(0, 7);

function previousMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export function computeTaskAnalytics(
  tasks: AnalyticsTask[],
  currentMemberId: string,
  options: { timeZone?: string; now?: Date } = {},
): TaskAnalytics {
  const timeZone = options.timeZone ?? "UTC";
  const today = todayKey(timeZone, options.now);
  const thisMonth = monthKey(today);
  const lastMonth = previousMonth(thisMonth);

  const categories = {
    task: () => true,
    assigned: (t: AnalyticsTask) => t.assigneeId === currentMemberId,
    completed: (t: AnalyticsTask) => t.status === TaskStatus.DONE,
    incomplete: (t: AnalyticsTask) => t.status !== TaskStatus.DONE,
    overdue: (t: AnalyticsTask) => {
      if (t.status === TaskStatus.DONE) return false;
      const key = toDateKey(t.dueDate);
      return !!key && diffDateKeys(key, today) < 0;
    },
  };

  const createdMonth = (t: AnalyticsTask) => monthKey(todayKey(timeZone, new Date(t.$createdAt)));

  const stat = (predicate: (t: AnalyticsTask) => boolean) => {
    const matching = tasks.filter(predicate);
    const createdThisMonth = matching.filter((t) => createdMonth(t) === thisMonth).length;
    const createdLastMonth = matching.filter((t) => createdMonth(t) === lastMonth).length;
    return { count: matching.length, difference: createdThisMonth - createdLastMonth };
  };

  const task = stat(categories.task);
  const assigned = stat(categories.assigned);
  const completed = stat(categories.completed);
  const incomplete = stat(categories.incomplete);
  const overdue = stat(categories.overdue);

  return {
    taskCount: task.count,
    taskDifference: task.difference,
    assignedTaskCount: assigned.count,
    assignedTaskDifference: assigned.difference,
    completedTaskCount: completed.count,
    completedTaskDifference: completed.difference,
    incompleteTaskCount: incomplete.count,
    incompleteTaskDifference: incomplete.difference,
    overdueTaskCount: overdue.count,
    overdueTaskDifference: overdue.difference,
  };
}
