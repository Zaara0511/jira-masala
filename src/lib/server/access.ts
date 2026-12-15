import "server-only";

import type { Databases } from "node-appwrite";

import { MEMBERS_ID, PROJECTS_ID, WORKSPACES_ID } from "@/config";
import { getMember } from "@/features/members/utils";
import { Member, MemberRole } from "@/features/members/types";
import type { Project } from "@/features/projects/types";
import type { Workspace } from "@/features/workspaces/types";

import { getDocumentOrNull } from "./documents";
import { badRequest, forbidden, notFound } from "./errors";

/**
 * Status-code conventions for the API (BUG-08 / BUG-21):
 *   401 – no valid session (set by sessionMiddleware only)
 *   403 – signed in, but not a member of the workspace or not an admin
 *   404 – the requested document does not exist
 *   400 – the request is malformed or references data from elsewhere
 */

export async function requireMember(
  databases: Databases,
  workspaceId: string,
  userId: string,
): Promise<Member> {
  const member = (await getMember({ databases, workspaceId, userId })) as Member | undefined;
  if (!member) {
    throw forbidden("You are not a member of this workspace");
  }
  return member;
}

export function requireAdmin(member: Member, action = "do this") {
  if (member.role !== MemberRole.ADMIN) {
    throw forbidden(`Only workspace admins can ${action}`);
  }
}

export async function requireWorkspace(databases: Databases, workspaceId: string) {
  const workspace = await getDocumentOrNull<Workspace>(databases, WORKSPACES_ID, workspaceId);
  if (!workspace) throw notFound("Workspace not found");
  return workspace;
}

/**
 * Validate that a project exists and belongs to `workspaceId` (BUG-01).
 * A project from another workspace is reported as a bad reference rather than
 * "forbidden", so its existence is not disclosed.
 */
export async function requireProjectInWorkspace(
  databases: Databases,
  projectId: string,
  workspaceId: string,
): Promise<Project> {
  const project = await getDocumentOrNull<Project>(databases, PROJECTS_ID, projectId);
  if (!project || project.workspaceId !== workspaceId) {
    throw badRequest("Project not found in this workspace");
  }
  return project;
}

/** Validate that an assignee (a member document) belongs to `workspaceId` (BUG-01). */
export async function requireMemberInWorkspace(
  databases: Databases,
  memberId: string,
  workspaceId: string,
): Promise<Member> {
  const member = await getDocumentOrNull<Member>(databases, MEMBERS_ID, memberId);
  if (!member || member.workspaceId !== workspaceId) {
    throw badRequest("Assignee is not a member of this workspace");
  }
  return member;
}
