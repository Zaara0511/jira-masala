import { Models } from "node-appwrite";

import type { Member } from "@/features/members/types";
import type { Project } from "@/features/projects/types";

export enum TaskStatus {
  BACKLOG = "BACKLOG",
  TODO = "TODO",
  IN_PROGRESS = "IN_PROGRESS",
  IN_REVIEW = "IN_REVIEW",
  DONE = "DONE"
};

/** Story priority (separate from the estimate, see src/lib/story-scales.ts). */
export enum TaskPriority {
  URGENT = "URGENT",
  HIGH = "HIGH",
  MEDIUM = "MEDIUM",
  LOW = "LOW",
  NONE = "NONE",
};

export type Task = Models.Document & {
  name: string;
  status: TaskStatus;
  workspaceId: string;
  assigneeId: string;
  projectId: string;
  position: number;
  dueDate: string;
  description?: string;
  /** Estimate in points (the stored attribute keeps its historical name). */
  weight?: number;
  /** Optional; missing on stories created before Phase 1 (reads as NONE). */
  priority?: TaskPriority;
};


/**
 * A task as returned by GET /api/tasks and GET /api/tasks/:id. `project` and
 * `assignee` are null when the referenced document no longer exists.
 */
export type PopulatedTask = Task & {
  project: Project | null;
  assignee: (Member & { name: string; email: string }) | null;
  /** Dependency summary (see docs/STORY_DEPENDENCY_ENGINE.md). */
  dependencies?: DependencySummary;
};

export interface DependencySummary {
  /** Stories this one is blocked by (any status). */
  blockedBy: number;
  /** Of those, how many are not finished: > 0 means this story is blocked. */
  openBlockers: number;
  /** Unfinished stories waiting on this one. */
  blocking: number;
}
