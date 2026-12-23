import { TaskPriority, TaskStatus } from "@/features/tasks/types";
import { addDaysToKey, type DateKey } from "@/lib/dates";

/**
 * Made-up sample data for the public homepage demo. It lives only in the
 * visitor's browser: nothing here is ever sent to the server or saved.
 * Due dates are relative to "today", so the demo always looks current.
 */

export interface DemoMember {
  id: string;
  name: string;
  isMe: boolean;
}

export interface DemoProject {
  id: string;
  name: string;
}

export interface DemoStory {
  id: string;
  name: string;
  status: TaskStatus;
  projectId: string;
  assigneeId: string | null;
  /** YYYY-MM-DD, or null for no due date. */
  dueDate: DateKey | null;
  priority: TaskPriority;
  /** Estimate in points, or null. */
  weight: number | null;
  /** Ids of stories that must be finished first. */
  blockedBy: string[];
  /** Day the story entered its current status (for time-in-status). */
  statusSince: DateKey;
}

export const DEMO_ME = "m-asha";

export const DEMO_MEMBERS: readonly DemoMember[] = [
  { id: DEMO_ME, name: "Asha", isMe: true },
  { id: "m-kabir", name: "Kabir", isMe: false },
  { id: "m-meera", name: "Meera", isMe: false },
  { id: "m-sam", name: "Sam", isMe: false },
];

export const DEMO_PROJECTS: readonly DemoProject[] = [
  { id: "p-checkout", name: "Checkout" },
  { id: "p-mobile", name: "Mobile app" },
  { id: "p-website", name: "Website" },
];

/** Most stories the demo holds, so it stays quick and readable. */
export const DEMO_MAX_STORIES = 24;
/** Longest idea a visitor can type into the demo. */
export const DEMO_MAX_IDEA = 200;
/** Longest story title (the same limit as the real form's Auto-fill title). */
export const DEMO_MAX_TITLE = 80;

/** Said wherever the demo's Auto-fill appears: it is Quick fill, not AI. */
export const DEMO_QUICK_FILL_NOTE =
  "This demo uses Quick fill: simple rules that read dates, priority, points, people and projects from your words. Real AI Auto-fill, which also writes the description and acceptance criteria, comes with an account.";

/** Clickable example ideas for the demo's Auto-fill. */
export const DEMO_EXAMPLE_IDEAS = [
  "Urgent: checkout crashes on iPhone, assign to me by Friday",
  "Add dark mode to the Mobile app, 5 points, next week",
  "Fix broken links on the Website, assign to Meera, 2 points",
] as const;

type Seed = Omit<DemoStory, "dueDate" | "statusSince"> & { due: number | null; since: number };

const SEED: Seed[] = [
  { id: "s-coupons", name: "Fix coupon codes at checkout", status: TaskStatus.IN_PROGRESS, projectId: "p-checkout", assigneeId: DEMO_ME, due: 1, priority: TaskPriority.HIGH, weight: 3, blockedBy: [], since: -2 },
  { id: "s-notes", name: "Write release notes for 2.4", status: TaskStatus.TODO, projectId: "p-website", assigneeId: DEMO_ME, due: 4, priority: TaskPriority.MEDIUM, weight: 1, blockedBy: [], since: -3 },
  { id: "s-applepay", name: "Add Apple Pay button", status: TaskStatus.TODO, projectId: "p-checkout", assigneeId: DEMO_ME, due: 6, priority: TaskPriority.HIGH, weight: 5, blockedBy: ["s-sdk"], since: -4 },
  { id: "s-sdk", name: "Update the payment SDK", status: TaskStatus.IN_REVIEW, projectId: "p-checkout", assigneeId: "m-kabir", due: 2, priority: TaskPriority.HIGH, weight: 3, blockedBy: [], since: -4 },
  { id: "s-android", name: "Google sign-in on Android", status: TaskStatus.IN_REVIEW, projectId: "p-mobile", assigneeId: "m-sam", due: 3, priority: TaskPriority.MEDIUM, weight: 5, blockedBy: [], since: -1 },
  { id: "s-images", name: "Speed up product images", status: TaskStatus.IN_PROGRESS, projectId: "p-website", assigneeId: "m-meera", due: 5, priority: TaskPriority.LOW, weight: 2, blockedBy: [], since: -1 },
  { id: "s-push", name: "Push notification settings", status: TaskStatus.TODO, projectId: "p-mobile", assigneeId: "m-sam", due: 8, priority: TaskPriority.MEDIUM, weight: 3, blockedBy: [], since: -5 },
  { id: "s-onboarding", name: "Redesign the onboarding screens", status: TaskStatus.BACKLOG, projectId: "p-mobile", assigneeId: "m-meera", due: null, priority: TaskPriority.NONE, weight: 8, blockedBy: [], since: -9 },
  { id: "s-history", name: "Search in order history", status: TaskStatus.BACKLOG, projectId: "p-checkout", assigneeId: DEMO_ME, due: 12, priority: TaskPriority.LOW, weight: 5, blockedBy: [], since: -6 },
  { id: "s-pricing", name: "Update the pricing page copy", status: TaskStatus.DONE, projectId: "p-website", assigneeId: DEMO_ME, due: -1, priority: TaskPriority.MEDIUM, weight: 2, blockedBy: [], since: -1 },
];

/** A fresh copy of the sample board for the given day. */
export function createDemoStories(today: DateKey): DemoStory[] {
  return SEED.map(({ due, since, ...story }) => ({
    ...story,
    blockedBy: [...story.blockedBy],
    dueDate: due === null ? null : addDaysToKey(today, due),
    statusSince: addDaysToKey(today, since),
  }));
}

export const memberName = (id: string | null | undefined) =>
  DEMO_MEMBERS.find((m) => m.id === id)?.name ?? "Unassigned";

export const projectName = (id: string | null | undefined) =>
  DEMO_PROJECTS.find((p) => p.id === id)?.name ?? "No project";
