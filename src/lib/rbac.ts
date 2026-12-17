/**
 * Role-based access control: the ONE definition of who can do what.
 *
 * Pure (no I/O), shared by the API (enforcement) and the UI (what to show).
 * The UI only hides controls; the server re-checks every request with the
 * same functions. See docs/RBAC_ARCHITECTURE.md.
 *
 *   Workspace roles  OWNER > ADMIN > MEMBER > VIEWER
 *   Project roles    ADMIN > MEMBER > VIEWER   (per project, optional)
 *
 * Effective project role (first rule that applies):
 *   1. workspace OWNER or ADMIN          → project ADMIN (cannot be lowered)
 *   2. an explicit project role exists   → that role (raise or lower)
 *   3. the project is private            → no access
 *   4. workspace MEMBER / VIEWER         → project MEMBER / VIEWER
 */

export const WorkspaceRole = {
  OWNER: "OWNER",
  ADMIN: "ADMIN",
  MEMBER: "MEMBER",
  VIEWER: "VIEWER",
} as const;
export type WorkspaceRole = (typeof WorkspaceRole)[keyof typeof WorkspaceRole];

export const ProjectRole = {
  ADMIN: "ADMIN",
  MEMBER: "MEMBER",
  VIEWER: "VIEWER",
} as const;
export type ProjectRole = (typeof ProjectRole)[keyof typeof ProjectRole];

export const WORKSPACE_ROLE_RANK: Record<WorkspaceRole, number> = { OWNER: 3, ADMIN: 2, MEMBER: 1, VIEWER: 0 };
export const PROJECT_ROLE_RANK: Record<ProjectRole, number> = { ADMIN: 2, MEMBER: 1, VIEWER: 0 };

export const WORKSPACE_ROLE_LABEL: Record<WorkspaceRole, string> = { OWNER: "Owner", ADMIN: "Admin", MEMBER: "Member", VIEWER: "Viewer" };
export const PROJECT_ROLE_LABEL: Record<ProjectRole, string> = { ADMIN: "Project admin", MEMBER: "Project member", VIEWER: "Project viewer" };

/** Workspace-scoped permissions. */
export const WorkspacePermission = {
  VIEW: "workspace.view",
  EDIT_SETTINGS: "workspace.settings.edit",
  DELETE: "workspace.delete",
  TRANSFER_OWNERSHIP: "workspace.ownership.transfer",
  VIEW_MEMBERS: "workspace.members.view",
  INVITE_MEMBERS: "workspace.members.invite",
  REMOVE_MEMBERS: "workspace.members.remove",
  CHANGE_ROLES: "workspace.members.changeRole",
  CREATE_PROJECT: "workspace.projects.create",
  /** Deleting a project removes all its stories: workspace admins/owners only. */
  DELETE_PROJECTS: "workspace.projects.delete",
  USE_AI: "workspace.ai.use",
  VIEW_INSIGHTS: "workspace.insights.view",
  GENERATE_HANDOVER: "workspace.handover.generate",
  VIEW_ACTIVITY: "workspace.activity.view",
  /** Reserved: no integrations exist yet. Owners/admins only, by default. */
  MANAGE_INTEGRATIONS: "workspace.integrations.manage",
  ACCESS_ADMIN_SETTINGS: "workspace.admin.access",
} as const;
export type WorkspacePermission = (typeof WorkspacePermission)[keyof typeof WorkspacePermission];

/** Project-scoped permissions (stories, comments and dependencies live in projects). */
export const ProjectPermission = {
  VIEW: "project.view",
  EDIT_SETTINGS: "project.settings.edit",
  MANAGE_MEMBERS: "project.members.manage",
  /** Reserved: workflows are fixed today. */
  MANAGE_WORKFLOWS: "project.workflows.manage",
  VIEW_ANALYTICS: "project.analytics.view",
  VIEW_STORIES: "story.view",
  CREATE_STORIES: "story.create",
  EDIT_STORIES: "story.edit",
  DELETE_STORIES: "story.delete",
  ASSIGN_STORIES: "story.assign",
  PLAN_STORIES: "story.planning.edit",
  CHANGE_STATUS: "story.status.change",
  MANAGE_DEPENDENCIES: "story.dependencies.manage",
  COMMENT: "comment.create",
  MODERATE_COMMENTS: "comment.moderate",
} as const;
export type ProjectPermission = (typeof ProjectPermission)[keyof typeof ProjectPermission];

const WP = WorkspacePermission;
const PP = ProjectPermission;

/** Default permissions per workspace role. Higher roles include lower ones. */
export const WORKSPACE_ROLE_PERMISSIONS: Record<WorkspaceRole, readonly WorkspacePermission[]> = {
  VIEWER: [WP.VIEW, WP.VIEW_MEMBERS, WP.VIEW_INSIGHTS, WP.VIEW_ACTIVITY],
  MEMBER: [WP.VIEW, WP.VIEW_MEMBERS, WP.VIEW_INSIGHTS, WP.VIEW_ACTIVITY, WP.CREATE_PROJECT, WP.USE_AI, WP.GENERATE_HANDOVER],
  ADMIN: [
    WP.VIEW, WP.VIEW_MEMBERS, WP.VIEW_INSIGHTS, WP.VIEW_ACTIVITY, WP.CREATE_PROJECT, WP.USE_AI, WP.GENERATE_HANDOVER,
    WP.EDIT_SETTINGS, WP.INVITE_MEMBERS, WP.REMOVE_MEMBERS, WP.CHANGE_ROLES, WP.DELETE_PROJECTS, WP.MANAGE_INTEGRATIONS, WP.ACCESS_ADMIN_SETTINGS,
  ],
  OWNER: Object.values(WP),
};

/** Default permissions per (effective) project role. */
export const PROJECT_ROLE_PERMISSIONS: Record<ProjectRole, readonly ProjectPermission[]> = {
  VIEWER: [PP.VIEW, PP.VIEW_ANALYTICS, PP.VIEW_STORIES],
  MEMBER: [
    PP.VIEW, PP.VIEW_ANALYTICS, PP.VIEW_STORIES, PP.CREATE_STORIES, PP.EDIT_STORIES, PP.ASSIGN_STORIES,
    PP.PLAN_STORIES, PP.CHANGE_STATUS, PP.MANAGE_DEPENDENCIES, PP.COMMENT,
  ],
  ADMIN: Object.values(PP),
};

export const isWorkspaceRole = (value: unknown): value is WorkspaceRole =>
  typeof value === "string" && value in WORKSPACE_ROLE_RANK;
export const isProjectRole = (value: unknown): value is ProjectRole =>
  typeof value === "string" && value in PROJECT_ROLE_RANK;

/**
 * Stored member role → workspace role. Legacy data has ADMIN/MEMBER only.
 * Until a workspace has an explicit OWNER stored, its creator
 * (workspace.userId) who is still ADMIN is treated as the owner; this
 * changes no powers they had before. Once any OWNER is stored (by the
 * migration or by promoting someone), only stored OWNERs are owners.
 * Unknown values get the least privilege (VIEWER), never more.
 */
export function effectiveWorkspaceRole(
  member: { role?: string | null; userId: string },
  workspace: { userId?: string | null } | null,
  hasStoredOwner = false,
): WorkspaceRole {
  const role = member.role;
  if (role === WorkspaceRole.OWNER) return WorkspaceRole.OWNER;
  if (role === WorkspaceRole.ADMIN) {
    const legacyOwner = !hasStoredOwner && !!workspace?.userId && workspace.userId === member.userId;
    return legacyOwner ? WorkspaceRole.OWNER : WorkspaceRole.ADMIN;
  }
  if (role === WorkspaceRole.MEMBER) return WorkspaceRole.MEMBER;
  return WorkspaceRole.VIEWER;
}

export function effectiveProjectRole(input: {
  workspaceRole: WorkspaceRole;
  /** Explicit role on this project, if any. */
  projectRole?: string | null;
  isPrivate?: boolean | null;
}): ProjectRole | null {
  if (input.workspaceRole === WorkspaceRole.OWNER || input.workspaceRole === WorkspaceRole.ADMIN) return ProjectRole.ADMIN;
  if (isProjectRole(input.projectRole)) return input.projectRole;
  if (input.isPrivate) return null;
  return input.workspaceRole === WorkspaceRole.MEMBER ? ProjectRole.MEMBER : ProjectRole.VIEWER;
}

export const workspaceCan = (role: WorkspaceRole | null | undefined, permission: WorkspacePermission) =>
  !!role && WORKSPACE_ROLE_PERMISSIONS[role].includes(permission);

export const projectCan = (role: ProjectRole | null | undefined, permission: ProjectPermission) =>
  !!role && PROJECT_ROLE_PERMISSIONS[role].includes(permission);

/**
 * Who may give `target` the role `next`? (Changing a role.)
 *  - Only OWNERs can create, change or remove OWNERs, or touch another
 *    OWNER/ADMIN's role at owner level.
 *  - ADMINs can set MEMBER/VIEWER/ADMIN on members, viewers and admins, but
 *    never on an OWNER and never make anyone OWNER.
 *  - Nobody else changes roles; nobody can raise themselves.
 */
export function canChangeWorkspaceRole(actor: WorkspaceRole, target: WorkspaceRole, next: WorkspaceRole, isSelf: boolean): boolean {
  if (!workspaceCan(actor, WP.CHANGE_ROLES)) return false;
  if (isSelf && WORKSPACE_ROLE_RANK[next] > WORKSPACE_ROLE_RANK[actor]) return false;
  if (actor === WorkspaceRole.OWNER) return true;
  // ADMIN
  if (target === WorkspaceRole.OWNER || next === WorkspaceRole.OWNER) return false;
  return true;
}

/** Who may remove `target` from the workspace (leaving is separate)? */
export function canRemoveWorkspaceMember(actor: WorkspaceRole, target: WorkspaceRole): boolean {
  if (!workspaceCan(actor, WP.REMOVE_MEMBERS)) return false;
  if (target === WorkspaceRole.OWNER) return actor === WorkspaceRole.OWNER;
  return true;
}

/** Plain-language summary per role, shown in the role picker. */
export const WORKSPACE_ROLE_DESCRIPTION: Record<WorkspaceRole, string> = {
  OWNER: "Full control, including deleting the workspace and managing owners and admins.",
  ADMIN: "Manages settings, members, roles and every project. Cannot delete the workspace or change owners.",
  MEMBER: "Creates projects and works on stories in the projects they can access.",
  VIEWER: "Read-only: sees projects, stories and insights, but cannot change anything.",
};

export const PROJECT_ROLE_DESCRIPTION: Record<ProjectRole, string> = {
  ADMIN: "Manages the project's settings and members, and can delete stories and moderate comments.",
  MEMBER: "Creates and edits stories, assigns work, comments and manages dependencies.",
  VIEWER: "Read-only access to the project.",
};
