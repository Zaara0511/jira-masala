import type { Models } from "node-appwrite";

import type { StoryProgress } from "@/lib/story-progress";

import type { EpicColor } from "./lib/epics";

export type Epic = Models.Document & {
  workspaceId: string;
  projectId: string;
  name: string;
  color: EpicColor;
};

export type EpicWithProgress = Epic & { progress: StoryProgress };
