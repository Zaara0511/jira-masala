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

export enum TaskWeight {
  VERY_LOW = 1,
  LOW = 2,
  MEDIUM = 3,
  HIGH = 4,
  CRITICAL = 5,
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
  weight?: number;
};


/**
 * A task as returned by GET /api/tasks and GET /api/tasks/:id. `project` and
 * `assignee` are null when the referenced document no longer exists.
 */
export type PopulatedTask = Task & {
  project: Project | null;
  assignee: (Member & { name: string; email: string }) | null;
};
