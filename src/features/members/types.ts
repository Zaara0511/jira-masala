import { Models } from "node-appwrite";

import { WorkspaceRole } from "@/lib/rbac";

/** Stored workspace role (same values as WorkspaceRole; see src/lib/rbac.ts). */
export const MemberRole = WorkspaceRole;
export type MemberRole = WorkspaceRole;

export type Member = Models.Document & {
  workspaceId: string;
  userId: string;
  role: MemberRole;
  designation?: string;
};
