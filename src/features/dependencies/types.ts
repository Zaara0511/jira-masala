import type { Models } from "node-appwrite";

import type { TaskStatus } from "@/features/tasks/types";

/**
 * One dependency edge: `blocker` must be finished before `blocked`.
 * Both project IDs are stored so deleting a project (or moving a story)
 * can find its edges without loading the graph.
 */
export type Dependency = Models.Document & {
  workspaceId: string;
  blockerId: string;
  blockedId: string;
  blockerProjectId: string;
  blockedProjectId: string;
  createdBy: string;
};

/** A story on the other end of a dependency, as shown in the UI. */
export interface RelatedStory {
  dependencyId: string;
  id: string;
  name: string;
  status: TaskStatus;
  dueDate: string | null;
  projectId: string;
  projectName: string | null;
  assigneeName: string | null;
  /** Finished (terminal status). */
  done: boolean;
}

export interface StoryDependencies {
  /** Stories that must finish before this one. */
  blockedBy: RelatedStory[];
  /** Stories waiting on this one. */
  blocks: RelatedStory[];
  /** True when any blocker is unfinished. */
  isBlocked: boolean;
}
