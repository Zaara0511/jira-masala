import "server-only";

import { createHash, randomInt, timingSafeEqual } from "node:crypto";

import { effectiveWorkspaceRole, workspaceCan, WorkspacePermission } from "@/lib/rbac";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** A new invite code from a cryptographically secure source (G6). Same alphabet and length as before. */
export function generateInviteCode(length = 6): string {
  let code = "";
  for (let i = 0; i < length; i += 1) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

/**
 * Constant-time comparison of a submitted code with the stored one. Both are
 * hashed first, so their lengths never leak either. A workspace without a
 * code never matches. Existing codes keep working.
 */
export function inviteCodeMatches(stored: unknown, submitted: unknown): boolean {
  if (typeof stored !== "string" || stored.length === 0 || typeof submitted !== "string") return false;
  const a = createHash("sha256").update(stored).digest();
  const b = createHash("sha256").update(submitted).digest();
  return timingSafeEqual(a, b);
}

/** The workspace as `member` may see it: the invite code only for those who can invite. */
export function withInviteCodeFor<W extends { inviteCode?: string; userId?: string | null }>(
  workspace: W,
  member: { role?: string | null; userId: string } | null | undefined,
): W {
  // Owners and admins can invite whether or not an owner is stored, so the
  // legacy-owner rule does not change the answer.
  const canInvite = !!member && workspaceCan(effectiveWorkspaceRole(member, workspace, true), WorkspacePermission.INVITE_MEMBERS);
  return canInvite ? workspace : { ...workspace, inviteCode: "" };
}
