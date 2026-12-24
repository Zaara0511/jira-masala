/** Sprint rules shared by the API and the UI (pure, no I/O). */

export const SprintStatus = {
  PLANNED: "PLANNED",
  ACTIVE: "ACTIVE",
  COMPLETED: "COMPLETED",
} as const;
export type SprintStatus = (typeof SprintStatus)[keyof typeof SprintStatus];

export const SPRINT_NAME_MAX = 64;
/** Stories added in one request (also Appwrite's limit of values per query). */
export const SPRINT_STORIES_MAX = 100;

export interface SprintProgress {
  stories: number;
  doneStories: number;
  points: number;
  donePoints: number;
  /** By points when any story is estimated, otherwise by stories. */
  percent: number;
}

type StoryLike = { $id: string; status: string; weight?: number | null };

const points = (weight: unknown) => (typeof weight === "number" && Number.isFinite(weight) && weight > 0 ? weight : 0);

export function sprintProgress(stories: StoryLike[]): SprintProgress {
  let doneStories = 0;
  let total = 0;
  let donePoints = 0;
  for (const s of stories) {
    const p = points(s.weight);
    total += p;
    if (s.status === "DONE") {
      doneStories += 1;
      donePoints += p;
    }
  }
  const percent = total > 0 ? Math.round((donePoints / total) * 100) : stories.length > 0 ? Math.round((doneStories / stories.length) * 100) : 0;
  return { stories: stories.length, doneStories, points: total, donePoints, percent };
}

export const unfinishedStoryIds = (stories: StoryLike[]) => stories.filter((s) => s.status !== "DONE").map((s) => s.$id);

/** An error message when the end is before the start; null when the dates are fine. Date keys (YYYY-MM-DD). */
export function sprintDatesError(start: string | null | undefined, end: string | null | undefined): string | null {
  if (start && end && end < start) return "The end date must be on or after the start date";
  return null;
}

export function nextSprintName(existing: string[]): string {
  let max = 0;
  for (const name of existing) {
    const m = /^Sprint (\d+)$/.exec(name.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `Sprint ${max + 1}`;
}

type SortableSprint = { $id: string; status: string; $createdAt: string; completedAt?: string | null };
const RANK: Record<string, number> = { ACTIVE: 0, PLANNED: 1, COMPLETED: 2 };

/** Active first, then planned (oldest first), then completed (newest first). */
export function sortSprints<T extends SortableSprint>(sprints: T[]): T[] {
  return [...sprints].sort((a, b) => {
    const r = (RANK[a.status] ?? 3) - (RANK[b.status] ?? 3);
    if (r !== 0) return r;
    if (a.status === SprintStatus.COMPLETED) return String(b.completedAt ?? b.$createdAt).localeCompare(String(a.completedAt ?? a.$createdAt));
    return a.$createdAt.localeCompare(b.$createdAt);
  });
}
