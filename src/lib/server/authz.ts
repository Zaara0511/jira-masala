import "server-only";

import { createHash } from "node:crypto";
import { Query, type Databases, type Models } from "node-appwrite";

import { DATABASE_ID, MEMBERS_ID, PROJECT_MEMBERS_ID, PROJECTS_ID, TASKS_ID, WORKSPACES_ID } from "@/config";
import type { Task } from "@/features/tasks/types";
import { getMember } from "@/features/members/utils";
import type { Member } from "@/features/members/types";
import type { Project } from "@/features/projects/types";
import type { Workspace } from "@/features/workspaces/types";
import {
  effectiveProjectRole,
  effectiveWorkspaceRole,
  isProjectRole,
  projectCan,
  workspaceCan,
  type ProjectPermission,
  type ProjectRole,
  type WorkspacePermission,
  WorkspaceRole,
} from "@/lib/rbac";

import { deleteAllDocuments, getDocumentOrNull, listAllDocuments, MAX_QUERY_VALUES } from "./documents";
import { forbidden, notFound } from "./errors";

/**
 * Server-side authorization. Every protected route builds an AccessContext
 * for the caller (fresh on every request: no cache, so a removal or role
 * change applies to the very next request) and checks permissions with
 * the shared model in src/lib/rbac.ts.
 *
 * Conventions:
 *   401  no session (sessionMiddleware)
 *   403  not a member of the workspace, or a member without the permission
 *   404  a private project (or a story in one) the caller cannot see:
 *        its existence is not revealed to other workspace members
 */

export type ProjectMembership = Models.Document & {
  workspaceId: string;
  projectId: string;
  memberId: string;
  userId: string;
  role: ProjectRole;
};

export interface AccessContext {
  userId: string;
  workspaceId: string;
  member: Member;
  workspace: Workspace | null;
  /** True once the workspace stores an explicit OWNER (see effectiveWorkspaceRole). */
  hasStoredOwner: boolean;
  role: WorkspaceRole;
  /** Explicit project roles of this member, by project ID. */
  projectRoles: Map<string, ProjectRole>;
  can(permission: WorkspacePermission): boolean;
  projectRole(project: Pick<Project, "$id" | "isPrivate">): ProjectRole | null;
  canInProject(project: Pick<Project, "$id" | "isPrivate">, permission: ProjectPermission): boolean;
}

/** A collection or attribute that does not exist yet behaves as empty. */
const isMissing = (error: unknown) => {
  const e = error as { code?: number; type?: string; message?: string };
  return e?.code === 404 && (e.type === "collection_not_found" || /collection/i.test(e.message ?? ""));
};

export async function listProjectMemberships(databases: Databases, queries: string[]): Promise<ProjectMembership[]> {
  try {
    return await listAllDocuments<ProjectMembership>(databases, PROJECT_MEMBERS_ID, queries);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

export const projectMembershipId = (projectId: string, memberId: string) =>
  `pm${createHash("sha256").update(`${projectId}:${memberId}`).digest("hex").slice(0, 34)}`;

function buildContext(member: Member, workspace: Workspace | null, memberships: ProjectMembership[], hasStoredOwner: boolean): AccessContext {
  const role = effectiveWorkspaceRole(member, workspace, hasStoredOwner);
  const projectRoles = new Map<string, ProjectRole>();
  for (const pm of memberships) if (isProjectRole(pm.role)) projectRoles.set(pm.projectId, pm.role);
  const projectRole = (project: Pick<Project, "$id" | "isPrivate">) =>
    effectiveProjectRole({ workspaceRole: role, projectRole: projectRoles.get(project.$id), isPrivate: project.isPrivate });
  return {
    userId: member.userId,
    workspaceId: member.workspaceId,
    member,
    workspace,
    hasStoredOwner,
    role,
    projectRoles,
    can: (permission) => workspaceCan(role, permission),
    projectRole,
    canInProject: (project, permission) => projectCan(projectRole(project), permission),
  };
}

/** Does any member of the workspace have OWNER stored? (false if the schema cannot store it yet) */
export async function workspaceHasStoredOwner(databases: Databases, workspaceId: string): Promise<boolean> {
  try {
    const result = await databases.listDocuments(DATABASE_ID, MEMBERS_ID, [
      Query.equal("workspaceId", workspaceId),
      Query.equal("role", "OWNER"),
      Query.limit(1),
    ]);
    return result.total > 0;
  } catch {
    return false;
  }
}

/** Load the caller's access to a workspace. 403 if they are not a member. */
export async function loadAccess(databases: Databases, workspaceId: string, userId: string): Promise<AccessContext> {
  const member = (await getMember({ databases, workspaceId, userId })) as Member | undefined;
  if (!member) throw forbidden("You are not a member of this workspace");
  const [workspace, memberships, hasStoredOwner] = await Promise.all([
    getDocumentOrNull<Workspace>(databases, WORKSPACES_ID, workspaceId),
    listProjectMemberships(databases, [Query.equal("workspaceId", workspaceId), Query.equal("memberId", member.$id)]),
    workspaceHasStoredOwner(databases, workspaceId),
  ]);
  return buildContext(member, workspace, memberships, hasStoredOwner);
}

export function requireWorkspacePermission(access: AccessContext, permission: WorkspacePermission, message = "You do not have permission to do this") {
  if (!access.can(permission)) throw forbidden(message);
}

/**
 * Load a project and the caller's access to it. 404 when the project does
 * not exist, is in a workspace they are not in, or is private to them.
 */
export async function loadProjectAccess(databases: Databases, projectId: string, userId: string) {
  const project = await getDocumentOrNull<Project>(databases, PROJECTS_ID, projectId);
  if (!project) throw notFound("Project not found");
  // Not a member of that workspace: 403, like every workspace-scoped
  // endpoint (BUG-21). A private project inside the caller's own workspace
  // that they cannot see: 404, so its existence is not revealed.
  const access = await loadAccess(databases, project.workspaceId, userId);
  if (!access.projectRole(project)) throw notFound("Project not found");
  return { project, access, role: access.projectRole(project)! };
}

export function requireProjectPermission(
  access: AccessContext,
  project: Pick<Project, "$id" | "isPrivate">,
  permission: ProjectPermission,
  message = "You do not have permission to do this in this project",
) {
  if (!access.projectRole(project)) throw notFound("Project not found");
  if (!access.canInProject(project, permission)) throw forbidden(message);
}

/** The workspace's projects the caller can see (private ones filtered out). */
export async function visibleProjects(databases: Databases, access: AccessContext): Promise<Project[]> {
  const projects = await listAllDocuments<Project>(databases, PROJECTS_ID, [Query.equal("workspaceId", access.workspaceId)]);
  return projects.filter((p) => access.projectRole(p) !== null);
}

/**
 * IDs of projects the caller cannot see. Lists filter stories by these, so
 * private projects never leak through workspace-wide views. Usually empty.
 */
export async function hiddenProjectIds(databases: Databases, access: AccessContext): Promise<Set<string>> {
  const projects = await listAllDocuments<Project>(databases, PROJECTS_ID, [Query.equal("workspaceId", access.workspaceId)]);
  return new Set(projects.filter((p) => access.projectRole(p) === null).map((p) => p.$id));
}

/** Owners and admins see every project, including the history of deleted ones. */
export const seesAllProjects = (access: AccessContext) =>
  access.role === WorkspaceRole.OWNER || access.role === WorkspaceRole.ADMIN;

/**
 * Queries that keep only documents whose `attribute` (a project ID) is a
 * project the caller can see now, or that have no project at all (genuine
 * workspace events). Projects that no longer exist are excluded, so the
 * history of a deleted private project never reaches people who could not
 * see it. Owners and admins get no restriction.
 *
 * A positive filter (rather than one `notEqual` per hidden project) keeps
 * pagination and totals exact, keeps rows with no project (SQL `!=` drops
 * NULLs), and respects Appwrite's 100-values-per-query limit by chunking.
 */
export async function projectScopeQueries(databases: Databases, access: AccessContext, attribute = "projectId"): Promise<string[]> {
  if (seesAllProjects(access)) return [];
  const projects = await listAllDocuments<Project>(databases, PROJECTS_ID, [Query.equal("workspaceId", access.workspaceId)]);
  const visible = projects.filter((p) => access.projectRole(p) !== null).map((p) => p.$id);
  if (visible.length === 0) return [Query.isNull(attribute)];
  const chunks: string[] = [];
  for (let i = 0; i < visible.length; i += MAX_QUERY_VALUES) {
    chunks.push(Query.equal(attribute, visible.slice(i, i + MAX_QUERY_VALUES)));
  }
  return [Query.or([Query.isNull(attribute), ...chunks])];
}

/**
 * Set (or clear, with null) a member's explicit role on a project. The
 * document ID is derived from (project, member), so concurrent updates
 * converge on one document instead of creating duplicates.
 */
export async function setProjectRole(
  databases: Databases,
  project: Pick<Project, "$id" | "workspaceId">,
  member: Pick<Member, "$id" | "userId">,
  role: ProjectRole | null,
) {
  const id = projectMembershipId(project.$id, member.$id);
  if (role === null) {
    try {
      await databases.deleteDocument(DATABASE_ID, PROJECT_MEMBERS_ID, id);
    } catch (error) {
      if ((error as { code?: number }).code !== 404) throw error;
    }
    return null;
  }
  const data = { workspaceId: project.workspaceId, projectId: project.$id, memberId: member.$id, userId: member.userId, role };
  try {
    return await databases.createDocument<ProjectMembership>(DATABASE_ID, PROJECT_MEMBERS_ID, id, data);
  } catch (error) {
    if ((error as { code?: number }).code !== 409) throw error;
    return databases.updateDocument<ProjectMembership>(DATABASE_ID, PROJECT_MEMBERS_ID, id, { role });
  }
}

/**
 * Load a story and the caller's access to its project. 404 for a missing
 * story or one in a private project the caller cannot see; 403 for a
 * workspace they are not in (as before).
 */
export async function loadTaskAccess(databases: Databases, taskId: string, userId: string) {
  const task = await getDocumentOrNull<Task>(databases, TASKS_ID, taskId);
  if (!task) throw notFound("Story not found");
  const access = await loadAccess(databases, task.workspaceId, userId);
  // A legacy orphan (project deleted before BUG-03) behaves as a public project.
  const project: Pick<Project, "$id" | "isPrivate" | "workspaceId"> =
    (await getDocumentOrNull<Project>(databases, PROJECTS_ID, task.projectId)) ?? { $id: task.projectId, isPrivate: false, workspaceId: task.workspaceId };
  if (!access.projectRole(project)) throw notFound("Story not found");
  return { task, project, access };
}

/** Another member's effective role on a project (e.g. to validate an assignee). */
export async function memberProjectRole(
  databases: Databases,
  access: AccessContext,
  project: Pick<Project, "$id" | "isPrivate">,
  member: Member,
): Promise<ProjectRole | null> {
  const workspaceRole = effectiveWorkspaceRole(member, access.workspace, access.hasStoredOwner);
  const explicit = await getDocumentOrNull<ProjectMembership>(databases, PROJECT_MEMBERS_ID, projectMembershipId(project.$id, member.$id)).catch(() => null);
  return effectiveProjectRole({ workspaceRole, projectRole: explicit?.role, isPrivate: project.isPrivate });
}

/** Remove project roles (tolerates the collection not existing yet). */
export async function deleteProjectMemberships(databases: Databases, queries: string[]) {
  try {
    await deleteAllDocuments(databases, PROJECT_MEMBERS_ID, queries);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}
