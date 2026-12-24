import { TaskPriority, TaskStatus } from "@/features/tasks/types";
import { detectBottlenecks, type Bottleneck } from "@/features/insights/lib/bottlenecks";
import type { InsightTask } from "@/features/insights/lib/flow";
import { isDateKey, type DateKey } from "@/lib/dates";
import { ESTIMATE_OPTIONS } from "@/lib/story-scales";
import { planToday, type PlanStory, type TodayPlan } from "@/lib/today-plan";

import {
  DEMO_MAX_STORIES,
  DEMO_MAX_TITLE,
  DEMO_ME,
  DEMO_MEMBERS,
  DEMO_PROJECTS,
  createDemoStories,
  memberName,
  type DemoStory,
} from "./demo-data";

/**
 * The homepage demo's state: a plain reducer over sample stories, kept in
 * React state in the browser. No network, no storage, no AI.
 */

export const DEMO_COLUMNS: readonly TaskStatus[] = [
  TaskStatus.BACKLOG,
  TaskStatus.TODO,
  TaskStatus.IN_PROGRESS,
  TaskStatus.IN_REVIEW,
  TaskStatus.DONE,
];

export const COLUMN_LABEL: Record<TaskStatus, string> = {
  [TaskStatus.BACKLOG]: "Backlog",
  [TaskStatus.TODO]: "To do",
  [TaskStatus.IN_PROGRESS]: "In progress",
  [TaskStatus.IN_REVIEW]: "In review",
  [TaskStatus.DONE]: "Done",
};

export interface DemoState {
  today: DateKey;
  /** Board order: stories appear in their column in this order. */
  stories: DemoStory[];
  /** Counter for new story ids. */
  created: number;
}

export interface DemoDraft {
  name: string;
  projectId: string;
  assigneeId: string | null;
  dueDate: DateKey | null;
  priority: TaskPriority;
  weight: number | null;
}

export type DemoAction =
  | { type: "move"; id: string; status: TaskStatus; index: number }
  | { type: "create"; draft: DemoDraft }
  | { type: "reset" };

export function initialDemoState(today: DateKey): DemoState {
  return { today, stories: createDemoStories(today), created: 0 };
}

export const canAddStory = (state: DemoState) => state.stories.length < DEMO_MAX_STORIES;

/** The stories of one column, in board order. */
export function column(state: DemoState, status: TaskStatus): DemoStory[] {
  return state.stories.filter((s) => s.status === status);
}

const VALID_STATUS = new Set<string>(DEMO_COLUMNS);
const VALID_PRIORITY = new Set<string>(Object.values(TaskPriority));
const VALID_WEIGHT = new Set<number>(ESTIMATE_OPTIONS.map((o) => o.value));

/** A visitor's draft made safe: trimmed, length-limited, only known values. */
export function cleanDraft(draft: DemoDraft): DemoDraft | null {
  const name = draft.name.replace(/\s+/g, " ").trim().slice(0, DEMO_MAX_TITLE);
  if (!name) return null;
  return {
    name,
    projectId: DEMO_PROJECTS.some((p) => p.id === draft.projectId) ? draft.projectId : DEMO_PROJECTS[0].id,
    assigneeId: DEMO_MEMBERS.some((m) => m.id === draft.assigneeId) ? draft.assigneeId : null,
    dueDate: draft.dueDate && isDateKey(draft.dueDate) ? draft.dueDate : null,
    priority: VALID_PRIORITY.has(draft.priority) ? draft.priority : TaskPriority.NONE,
    weight: draft.weight !== null && VALID_WEIGHT.has(draft.weight) ? draft.weight : null,
  };
}

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case "move": {
      if (!VALID_STATUS.has(action.status)) return state;
      const moved = state.stories.find((s) => s.id === action.id);
      if (!moved) return state;
      const rest = state.stories.filter((s) => s.id !== action.id);
      const updated: DemoStory =
        moved.status === action.status ? moved : { ...moved, status: action.status, statusSince: state.today };
      // Insert before the story now at `index` in the target column (or after its last story).
      const target = rest.filter((s) => s.status === action.status);
      const index = Math.max(0, Math.min(action.index, target.length));
      let at: number;
      if (index < target.length) at = rest.indexOf(target[index]);
      else if (target.length > 0) at = rest.indexOf(target[target.length - 1]) + 1;
      else at = rest.length;
      const stories = [...rest.slice(0, at), updated, ...rest.slice(at)];
      return { ...state, stories };
    }
    case "create": {
      if (!canAddStory(state)) return state;
      const draft = cleanDraft(action.draft);
      if (!draft) return state;
      const created = state.created + 1;
      const story: DemoStory = {
        id: `s-new-${created}`,
        status: TaskStatus.TODO,
        blockedBy: [],
        statusSince: state.today,
        ...draft,
      };
      // New stories go to the top of To do, where the visitor can see them.
      const firstTodo = state.stories.findIndex((s) => s.status === TaskStatus.TODO);
      const at = firstTodo === -1 ? state.stories.length : firstTodo;
      return { ...state, created, stories: [...state.stories.slice(0, at), story, ...state.stories.slice(at)] };
    }
    case "reset":
      return initialDemoState(state.today);
    default:
      return state;
  }
}

/** Unfinished blockers of a story, and unfinished stories waiting on it. */
export function dependencySummary(state: DemoState, story: DemoStory) {
  const open = (id: string) => state.stories.some((s) => s.id === id && s.status !== TaskStatus.DONE);
  const openBlockers = story.blockedBy.filter(open).length;
  const blocking =
    story.status === TaskStatus.DONE
      ? 0
      : state.stories.filter((s) => s.status !== TaskStatus.DONE && s.blockedBy.includes(story.id)).length;
  return { openBlockers, blocking };
}

/** Home's "best next story" for the demo user, from the same rules as the app. */
export function demoPlan(state: DemoState): TodayPlan {
  const mine: PlanStory[] = state.stories
    .filter((s) => s.assigneeId === DEMO_ME)
    .map((s) => ({
      $id: s.id,
      name: s.name,
      status: s.status,
      dueDate: s.dueDate,
      priority: s.priority,
      weight: s.weight,
      dependencies: { openBlockers: dependencySummary(state, s).openBlockers },
    }));
  return planToday(mine, state.today);
}

/** The app's risk and bottleneck checks, run on the demo board. */
export function demoRisks(state: DemoState): Bottleneck[] {
  // Noon UTC on the demo's "today", so the engine's calendar day matches the board.
  const now = new Date(`${state.today}T12:00:00.000Z`);
  const at = (key: DateKey) => `${key}T09:00:00.000Z`;
  const tasks: InsightTask[] = state.stories.map((s) => ({
    id: s.id,
    name: s.name,
    status: s.status,
    assigneeId: s.assigneeId ?? "",
    projectId: s.projectId,
    dueDate: s.dueDate,
    weight: s.weight,
    priority: s.priority,
    createdAt: at(s.statusSince),
    updatedAt: at(s.statusSince),
  }));
  const report = detectBottlenecks({
    tasks,
    statusChanges: [],
    memberNames: new Map(DEMO_MEMBERS.map((m) => [m.id, memberName(m.id)])),
    dependencies: state.stories.flatMap((s) => s.blockedBy.map((blockerId) => ({ blockerId, blockedId: s.id }))),
    now,
    timeZone: "UTC",
  });
  return report.bottlenecks;
}
