import { TaskPriority, TaskStatus } from "@/features/tasks/types";
import { addDaysToKey, diffDateKeys, toDateKey, type DateKey } from "@/lib/dates";
import { PRIORITY_RANK, isTerminal, priorityOf } from "@/lib/story-scales";

/**
 * Home's "today" section: the greeting, this week's progress and the one
 * best next story. Pure and rule-based (no AI), so the choice is predictable
 * and testable.
 */

export interface PlanStory {
  $id: string;
  name: string;
  status: TaskStatus | string;
  dueDate?: string | null;
  priority?: string | null;
  weight?: number | null;
  dependencies?: { openBlockers: number } | null;
}

export type Greeting = "Good morning" | "Good afternoon" | "Good evening";

/** Morning 5:00–11:59, afternoon 12:00–16:59, evening 17:00–4:59. */
export function greetingFor(hour: number): Greeting {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}

/** The first word of a display name, or null when there is no usable name. */
export function firstName(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first : null;
}

export const isBlocked = (story: PlanStory) => (story.dependencies?.openBlockers ?? 0) > 0;

interface Facts {
  days: number | null;
  overdue: boolean;
  dueSoon: boolean;
  inProgress: boolean;
  priority: number;
  estimate: number;
}

function factsOf(story: PlanStory, today: DateKey): Facts {
  const key = toDateKey(story.dueDate ?? null);
  const days = key ? diffDateKeys(key, today) : null;
  return {
    days,
    overdue: days !== null && days < 0,
    dueSoon: days !== null && days >= 0 && days <= 1,
    inProgress: story.status === TaskStatus.IN_PROGRESS,
    priority: PRIORITY_RANK[priorityOf(story)],
    estimate: typeof story.weight === "number" && story.weight > 0 ? story.weight : Number.POSITIVE_INFINITY,
  };
}

/**
 * Orders stories by: overdue, due today or tomorrow, already in progress,
 * highest priority, earliest due date, smallest estimate. Missing due dates
 * and estimates sort last; the id breaks remaining ties so the order is stable.
 */
export function compareStories(a: PlanStory, b: PlanStory, today: DateKey): number {
  const fa = factsOf(a, today);
  const fb = factsOf(b, today);
  const flag = (x: boolean, y: boolean) => Number(y) - Number(x);
  return (
    flag(fa.overdue, fb.overdue) ||
    flag(fa.dueSoon, fb.dueSoon) ||
    flag(fa.inProgress, fb.inProgress) ||
    fb.priority - fa.priority ||
    (fa.days ?? Number.POSITIVE_INFINITY) - (fb.days ?? Number.POSITIVE_INFINITY) ||
    fa.estimate - fb.estimate ||
    (a.$id < b.$id ? -1 : a.$id > b.$id ? 1 : 0)
  );
}

/** One short reason, e.g. "Due tomorrow and high priority". */
export function reasonFor(story: PlanStory, today: DateKey): string {
  const f = factsOf(story, today);
  const p = priorityOf(story);
  const priority = p === TaskPriority.URGENT ? "urgent" : p === TaskPriority.HIGH ? "high priority" : null;

  let lead: string | null = null;
  if (f.overdue) {
    const late = -(f.days as number);
    lead = `Overdue by ${late} ${late === 1 ? "day" : "days"}`;
  } else if (f.days === 0) lead = "Due today";
  else if (f.days === 1) lead = "Due tomorrow";
  else if (f.inProgress) lead = "Already in progress";

  if (lead && priority) return `${lead} and ${priority}`;
  if (lead) return lead;
  if (priority) return priority === "urgent" ? "Urgent" : "High priority";
  if (f.days !== null) return "Your earliest due date";
  return "Next on your list";
}

/** Monday–Sunday of the week containing `today`, as inclusive date keys. */
export function weekOf(today: DateKey): { start: DateKey; end: DateKey } {
  const [y, m, d] = today.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  const start = addDaysToKey(today, -((weekday + 6) % 7));
  return { start, end: addDaysToKey(start, 6) };
}

export interface TodayPlan {
  best: PlanStory | null;
  bestReason: string | null;
  alsoPending: PlanStory[];
  /** Unfinished stories waiting on another story. */
  blocked: PlanStory[];
  /** Stories due this week (Monday–Sunday), and how many of them are done. */
  week: { done: number; total: number };
}

/** `stories` must already be the signed-in member's stories in this workspace. */
export function planToday(stories: PlanStory[], today: DateKey, alsoLimit = 3): TodayPlan {
  const open = stories.filter((s) => !isTerminal(s.status));
  const blocked = open.filter(isBlocked);
  const ranked = open.filter((s) => !isBlocked(s)).sort((a, b) => compareStories(a, b, today));

  const { start, end } = weekOf(today);
  const thisWeek = stories.filter((s) => {
    const key = toDateKey(s.dueDate ?? null);
    return key !== null && key >= start && key <= end;
  });

  const best = ranked[0] ?? null;
  return {
    best,
    bestReason: best ? reasonFor(best, today) : null,
    alsoPending: ranked.slice(1, 1 + alsoLimit),
    blocked,
    week: { done: thisWeek.filter((s) => isTerminal(s.status)).length, total: thisWeek.length },
  };
}
