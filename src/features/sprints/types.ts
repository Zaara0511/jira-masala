import type { Models } from "node-appwrite";

import type { SprintProgress, SprintStatus } from "./lib/sprints";

export type Sprint = Models.Document & {
  workspaceId: string;
  projectId: string;
  name: string;
  status: SprintStatus;
  startDate?: string | null;
  endDate?: string | null;
  completedAt?: string | null;
};

export type SprintWithProgress = Sprint & { progress: SprintProgress };
