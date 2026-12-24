/** Progress of a group of stories (a sprint or an epic). Pure. */

export interface StoryProgress {
  stories: number;
  doneStories: number;
  points: number;
  donePoints: number;
  /** By points when any story is estimated, otherwise by stories. */
  percent: number;
}

type StoryLike = { $id: string; status: string; weight?: number | null };

const points = (weight: unknown) => (typeof weight === "number" && Number.isFinite(weight) && weight > 0 ? weight : 0);

export function storyProgress(stories: StoryLike[]): StoryProgress {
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
