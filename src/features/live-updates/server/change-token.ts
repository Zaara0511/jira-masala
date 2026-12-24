import "server-only";

import { createHash } from "node:crypto";
import { Query, type Databases, type Models } from "node-appwrite";

import { ACTIVITIES_ID, DATABASE_ID, NOTIFICATIONS_ID, TASKS_ID } from "@/config";
import { getMember } from "@/features/members/utils";
import { MemberRole, type Member } from "@/features/members/types";
import { loadAccess, projectScopeQueries } from "@/lib/server/authz";
import { forbidden } from "@/lib/server/errors";

/**
 * The "has anything changed?" check behind live updates.
 *
 * Each call costs at most 4 database reads, each returning at most one row
 * (Appwrite bills reads per row):
 *   1. the caller's membership: checked fresh on EVERY call, so someone
 *      removed from the workspace gets 403 straight away;
 *   2. the newest activity they may see (creates, edits, moves between
 *      columns, deletes, comments, links, project and member changes);
 *   3. the newest-updated story they may see (also catches reorders inside a
 *      column, which write no activity);
 *   4. their newest notification (a separate "inbox" token).
 *
 * Owners and admins see every project, so they need nothing more. For
 * members and viewers, which projects they may see (private projects) needs
 * a few more reads, so that scope is cached per member and role for
 * SCOPE_TTL_MS. The cache never grants access to data: every data request
 * still runs the full checks in its own route. It only decides which changes count towards the
 * token; a stale scope can at worst delay or add one harmless refresh. A role
 * change invalidates the entry at once (the role is part of the key).
 *
 * The tokens are hashes: they reveal no IDs, names or times.
 */

const SCOPE_TTL_MS = 10 * 60_000;
const SCOPE_CACHE_MAX = 1_000;

type Scope = { at: number; queries: string[]; key: string };
const scopeCache = new Map<string, Scope>();

/** For tests: forget cached scopes. */
export function resetChangeScopeCache() {
  scopeCache.clear();
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);

const ALL_PROJECTS: Scope = { at: 0, queries: [], key: "all" };

async function scopeFor(databases: Databases, workspaceId: string, userId: string, member: Member): Promise<Scope> {
  // A stored OWNER or ADMIN is always an owner or admin (effectiveWorkspaceRole), who sees every project.
  if (member.role === MemberRole.OWNER || member.role === MemberRole.ADMIN) return ALL_PROJECTS;
  const cacheKey = `${workspaceId}:${userId}:${member.$id}:${member.role}`;
  const cached = scopeCache.get(cacheKey);
  if (cached && Date.now() - cached.at < SCOPE_TTL_MS) return cached;

  const access = await loadAccess(databases, workspaceId, userId);
  const queries = await projectScopeQueries(databases, access);
  const scope: Scope = { at: Date.now(), queries, key: hash(`${access.role}|${queries.join("|")}`) };
  scopeCache.delete(cacheKey);
  scopeCache.set(cacheKey, scope);
  while (scopeCache.size > SCOPE_CACHE_MAX) {
    const oldest = scopeCache.keys().next().value;
    if (oldest === undefined) break;
    scopeCache.delete(oldest);
  }
  return scope;
}

const newest = async (databases: Databases, collectionId: string, queries: string[]) => {
  const result = await databases.listDocuments<Models.Document>(DATABASE_ID, collectionId, [...queries, Query.limit(1)]);
  const doc = result.documents[0];
  return `${result.total}:${doc?.$id ?? "-"}:${doc?.$updatedAt ?? "-"}`;
};

export async function computeChangeTokens(databases: Databases, workspaceId: string, userId: string) {
  const member = (await getMember({ databases, workspaceId, userId })) as Member | undefined;
  if (!member) throw forbidden("You are not a member of this workspace");
  const scope = await scopeFor(databases, workspaceId, userId, member);

  const [activity, story, inbox] = await Promise.all([
    newest(databases, ACTIVITIES_ID, [Query.equal("workspaceId", workspaceId), ...scope.queries, Query.orderDesc("$createdAt")]),
    newest(databases, TASKS_ID, [Query.equal("workspaceId", workspaceId), ...scope.queries, Query.orderDesc("$updatedAt")]),
    newest(databases, NOTIFICATIONS_ID, [Query.equal("workspaceId", workspaceId), Query.equal("recipientId", userId), Query.orderDesc("$createdAt")]),
  ]);

  return {
    data: hash(`${member.role}|${scope.key}|${activity}|${story}`),
    inbox: hash(`${userId}|${inbox}`),
  };
}
