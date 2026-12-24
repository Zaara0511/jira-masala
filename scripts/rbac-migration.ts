/**
 * RBAC migration (Phase 2): plan and apply. Pure enough to unit-test against
 * the emulator; the CLI is scripts/migrate-rbac.ts.
 *
 * What it does (and does not do):
 *  - STORE_OWNER: a workspace creator still stored as ADMIN, in a workspace
 *    with no stored OWNER, is stored as OWNER. They are already treated as
 *    owner at runtime (src/lib/rbac.ts), so this grants nothing new; it only
 *    makes the role explicit so later role changes behave predictably.
 *  - NO_OWNER: a workspace whose creator left or was demoted has no owner.
 *    Reported only. With --promote-oldest-admin, its longest-standing ADMIN
 *    is made OWNER. That DOES add powers (delete workspace, manage owners),
 *    so it never happens without the flag.
 *  - UNKNOWN_ROLE: a member role outside OWNER/ADMIN/MEMBER/VIEWER. Reported
 *    only (the app already treats it as VIEWER, the least privilege).
 *  - ORPHAN_PROJECT_ROLE: a project role pointing at a missing member or
 *    project, or at a member of another workspace. Reported only.
 * Re-running after --apply plans nothing (idempotent).
 */
import { Query, type Databases, type Models } from "node-appwrite";

type Doc = Models.Document & Record<string, unknown>;

export interface MigrationIds {
  databaseId: string;
  workspacesId: string;
  membersId: string;
  projectsId: string;
  projectMembersId?: string;
}

export type MigrationStep =
  | { kind: "STORE_OWNER"; workspaceId: string; workspaceName: string; memberId: string; userId: string }
  | { kind: "PROMOTE_ADMIN"; workspaceId: string; workspaceName: string; memberId: string; userId: string };

export type MigrationIssue =
  | { kind: "NO_OWNER"; workspaceId: string; workspaceName: string; admins: string[] }
  | { kind: "UNKNOWN_ROLE"; workspaceId: string; memberId: string; role: string }
  | { kind: "ORPHAN_PROJECT_ROLE"; projectMembershipId: string; reason: string };

export interface MigrationPlan {
  workspaces: number;
  members: number;
  steps: MigrationStep[];
  issues: MigrationIssue[];
}

const KNOWN = new Set(["OWNER", "ADMIN", "MEMBER", "VIEWER"]);

async function listAll(databases: Databases, databaseId: string, collectionId: string, queries: string[] = []): Promise<Doc[]> {
  const out: Doc[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await databases.listDocuments<Doc>(databaseId, collectionId, [
      ...queries,
      Query.limit(100),
      ...(cursor ? [Query.cursorAfter(cursor)] : []),
    ]);
    out.push(...page.documents);
    if (page.documents.length < 100) return out;
    cursor = page.documents[page.documents.length - 1].$id;
  }
}

export async function planRbacMigration(
  databases: Databases,
  ids: MigrationIds,
  options: { promoteOldestAdmin?: boolean } = {},
): Promise<MigrationPlan> {
  const workspaces = await listAll(databases, ids.databaseId, ids.workspacesId);
  const members = await listAll(databases, ids.databaseId, ids.membersId);
  const steps: MigrationStep[] = [];
  const issues: MigrationIssue[] = [];

  for (const ws of workspaces) {
    const wsMembers = members.filter((m) => m.workspaceId === ws.$id);
    for (const m of wsMembers) {
      if (!KNOWN.has(String(m.role))) issues.push({ kind: "UNKNOWN_ROLE", workspaceId: ws.$id, memberId: m.$id, role: String(m.role) });
    }
    if (wsMembers.some((m) => m.role === "OWNER")) continue; // already migrated

    const creator = wsMembers.find((m) => m.userId === ws.userId && m.role === "ADMIN");
    const name = String(ws.name ?? ws.$id);
    if (creator) {
      steps.push({ kind: "STORE_OWNER", workspaceId: ws.$id, workspaceName: name, memberId: creator.$id, userId: String(creator.userId) });
      continue;
    }
    const admins = wsMembers.filter((m) => m.role === "ADMIN").sort((a, b) => a.$createdAt.localeCompare(b.$createdAt));
    issues.push({ kind: "NO_OWNER", workspaceId: ws.$id, workspaceName: name, admins: admins.map((a) => a.$id) });
    if (options.promoteOldestAdmin && admins[0]) {
      steps.push({ kind: "PROMOTE_ADMIN", workspaceId: ws.$id, workspaceName: name, memberId: admins[0].$id, userId: String(admins[0].userId) });
    }
  }

  if (ids.projectMembersId) {
    let projectRoles: Doc[] = [];
    try {
      projectRoles = await listAll(databases, ids.databaseId, ids.projectMembersId);
    } catch (error) {
      if ((error as { code?: number }).code !== 404) throw error; // collection not created yet: nothing to check
    }
    if (projectRoles.length) {
      const projects = new Map((await listAll(databases, ids.databaseId, ids.projectsId)).map((p) => [p.$id, p]));
      const memberById = new Map(members.map((m) => [m.$id, m]));
      for (const pm of projectRoles) {
        const project = projects.get(String(pm.projectId));
        const member = memberById.get(String(pm.memberId));
        const reason = !project
          ? "project no longer exists"
          : !member
            ? "member no longer exists"
            : member.workspaceId !== project.workspaceId || pm.workspaceId !== project.workspaceId
              ? "member and project are in different workspaces"
              : null;
        if (reason) issues.push({ kind: "ORPHAN_PROJECT_ROLE", projectMembershipId: pm.$id, reason });
      }
    }
  }

  return { workspaces: workspaces.length, members: members.length, steps, issues };
}

export async function applyRbacMigration(databases: Databases, ids: MigrationIds, plan: MigrationPlan) {
  const done: MigrationStep[] = [];
  for (const step of plan.steps) {
    try {
      await databases.updateDocument(ids.databaseId, ids.membersId, step.memberId, { role: "OWNER" });
      done.push(step);
    } catch (error) {
      const message = (error as { message?: string }).message ?? String(error);
      throw new Error(
        `Stopped after ${done.length} of ${plan.steps.length} change(s): could not store OWNER for member ${step.memberId} (${message}). ` +
          `If the error mentions "role", add OWNER and VIEWER to the members.role attribute first. Re-running is safe.`,
      );
    }
  }
  return done;
}
