import { Models } from "node-appwrite";

export type Project = Models.Document & {
  name: string;
  imageUrl: string;
  workspaceId: string;
  /** Private projects are visible only to workspace owners/admins and people given a project role. */
  isPrivate?: boolean;
};
