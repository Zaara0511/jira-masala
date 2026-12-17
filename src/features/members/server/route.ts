import { z } from "zod";
import { Hono } from "hono";
import { Query, type Databases } from "node-appwrite";
import { zValidator } from "@hono/zod-validator";

import { createAdminClient } from "@/lib/appwrite";
import { DATABASE_ID, MEMBERS_ID, PROJECT_MEMBERS_ID } from "@/config";
import { sessionMiddleware } from "@/lib/session-middleware";
import { listProjectMemberships, loadAccess, requireWorkspacePermission } from "@/lib/server/authz";
import { deleteAllDocuments, getDocumentOrNull, getUserSummaries, listAllDocuments } from "@/lib/server/documents";
import { ApiError, badRequest, forbidden, notFound } from "@/lib/server/errors";
import {
  canChangeWorkspaceRole,
  canRemoveWorkspaceMember,
  effectiveWorkspaceRole,
  WORKSPACE_ROLE_PERMISSIONS,
  WorkspacePermission,
  WorkspaceRole,
} from "@/lib/rbac";

import { createActivity } from "@/features/activities/server/service";
import { EventCategory, EventAction } from "@/features/activities/types";

import { Member } from "../types";

/**
 * Workspace members and their roles. Rules (src/lib/rbac.ts):
 *  - anyone in the workspace can see the member list;
 *  - admins and owners manage roles; only owners create, change or remove
 *    owners; nobody raises their own role;
 *  - the last owner can never be removed, demoted or leave.
 */

/** Appwrite rejects a role the schema does not list yet (members.role enum). */
const isRoleSchemaError = (error: unknown) => {
  const e = error as { code?: number; message?: string };
  return e?.code === 400 && /role/i.test(e.message ?? "");
};

async function updateMember(databases: Databases, memberId: string, data: Record<string, unknown>, role?: string) {
  try {
    await databases.updateDocument(DATABASE_ID, MEMBERS_ID, memberId, data);
  } catch (error) {
    if (isRoleSchemaError(error)) {
      throw new ApiError(
        409,
        `The "${role}" role is not available on this server yet. An administrator must add it to the members role attribute (see docs/RBAC_ARCHITECTURE.md).`,
      );
    }
    throw error;
  }
}

const updateRole = (databases: Databases, memberId: string, role: string) => updateMember(databases, memberId, { role }, role);

const app = new Hono()
  .get(
    "/",
    sessionMiddleware,
    zValidator("query", z.object({ workspaceId: z.string().min(1) })),
    async (c) => {
      const { users } = await createAdminClient();
      const databases = c.get("databases");
      const user = c.get("user");
      const { workspaceId } = c.req.valid("query");

      const access = await loadAccess(databases, workspaceId, user.$id);
      requireWorkspacePermission(access, WorkspacePermission.VIEW_MEMBERS);

      const members = await listAllDocuments<Member>(databases, MEMBERS_ID, [
        Query.equal("workspaceId", workspaceId),
      ]);
      const names = await getUserSummaries(users, members.map((m) => m.userId));

      const populatedMembers = members.map((member) => {
        const summary = names.get(member.userId) ?? { name: "Unknown user", email: "" };
        // `role` is the effective role (a legacy creator-admin shows as OWNER).
        return { ...member, role: effectiveWorkspaceRole(member, access.workspace, access.hasStoredOwner), name: summary.name, email: summary.email };
      });

      return c.json({
        data: {
          total: populatedMembers.length,
          documents: populatedMembers,
        },
      });
    }
  )
  .get(
    "/me",
    sessionMiddleware,
    zValidator("query", z.object({ workspaceId: z.string().min(1) })),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { workspaceId } = c.req.valid("query");

      // Lets the UI show only what the server will allow. The server still
      // checks every request; this is never the security boundary.
      const access = await loadAccess(databases, workspaceId, user.$id);

      return c.json({
        data: {
          $id: access.member.$id,
          role: access.role,
          userId: access.member.userId,
          permissions: WORKSPACE_ROLE_PERMISSIONS[access.role],
        },
      });
    }
  )
  .delete(
    "/:memberId",
    sessionMiddleware,
    async (c) => {
      const { memberId } = c.req.param();
      const user = c.get("user");
      const databases = c.get("databases");

      const memberToDelete = await getDocumentOrNull<Member>(databases, MEMBERS_ID, memberId);
      if (!memberToDelete) throw notFound("Member not found");

      const access = await loadAccess(databases, memberToDelete.workspaceId, user.$id);
      const isSelf = access.member.$id === memberToDelete.$id;
      const targetRole = effectiveWorkspaceRole(memberToDelete, access.workspace, access.hasStoredOwner);

      // Anyone may leave; removing someone else needs the permission.
      if (!isSelf && !canRemoveWorkspaceMember(access.role, targetRole)) {
        throw forbidden(
          targetRole === WorkspaceRole.OWNER ? "Only an owner can remove another owner" : "Only workspace admins can remove other members",
        );
      }

      const allMembersInWorkspace = await listAllDocuments<Member>(databases, MEMBERS_ID, [
        Query.equal("workspaceId", memberToDelete.workspaceId),
      ]);

      if (allMembersInWorkspace.length === 1) {
        throw badRequest("Cannot delete the only member");
      }

      // Never leave a workspace without an owner.
      const owners = allMembersInWorkspace.filter((m) => effectiveWorkspaceRole(m, access.workspace, access.hasStoredOwner) === WorkspaceRole.OWNER);
      if (targetRole === WorkspaceRole.OWNER && owners.length === 1) {
        throw badRequest(
          isSelf
            ? "You are the only owner. Make someone else an owner before leaving."
            : "Cannot remove the only owner.",
        );
      }

      await databases.deleteDocument(DATABASE_ID, MEMBERS_ID, memberId);
      // Their project roles go with them (tolerates the collection not existing yet).
      if ((await listProjectMemberships(databases, [Query.equal("memberId", memberId)])).length) {
        await deleteAllDocuments(databases, PROJECT_MEMBERS_ID, [Query.equal("memberId", memberId)]);
      }

      await createActivity({
        databases,
        workspaceId: memberToDelete.workspaceId,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.MEMBERS,
        action: EventAction.REMOVED,
        entityType: "member",
        entityId: memberToDelete.$id,
        description: isSelf ? "Member left the workspace" : "Member removed from workspace"
      });

      return c.json({ data: { $id: memberToDelete.$id } });
    }
  )
  .patch(
    "/:memberId",
    sessionMiddleware,
    zValidator(
      "json",
      z.object({
        role: z.enum([WorkspaceRole.OWNER, WorkspaceRole.ADMIN, WorkspaceRole.MEMBER, WorkspaceRole.VIEWER]).optional(),
        designation: z.string().trim().max(100).optional().nullable(),
      }).strict()
    ),
    async (c) => {
      const { memberId } = c.req.param();
      const { role, designation } = c.req.valid("json");
      const user = c.get("user");
      const databases = c.get("databases");

      const memberToUpdate = await getDocumentOrNull<Member>(databases, MEMBERS_ID, memberId);
      if (!memberToUpdate) throw notFound("Member not found");

      const access = await loadAccess(databases, memberToUpdate.workspaceId, user.$id);
      requireWorkspacePermission(access, WorkspacePermission.CHANGE_ROLES, "Only workspace admins can change member roles or designations");

      const isSelf = access.member.$id === memberToUpdate.$id;
      const currentRole = effectiveWorkspaceRole(memberToUpdate, access.workspace, access.hasStoredOwner);

      if (role !== undefined && role !== currentRole) {
        if (!canChangeWorkspaceRole(access.role, currentRole, role, isSelf)) {
          throw forbidden(
            currentRole === WorkspaceRole.OWNER || role === WorkspaceRole.OWNER
              ? "Only an owner can make someone an owner or change an owner's role"
              : "You cannot give yourself a higher role",
          );
        }

        const allMembersInWorkspace = await listAllDocuments<Member>(databases, MEMBERS_ID, [
          Query.equal("workspaceId", memberToUpdate.workspaceId),
        ]);
        const owners = allMembersInWorkspace.filter((m) => effectiveWorkspaceRole(m, access.workspace, access.hasStoredOwner) === WorkspaceRole.OWNER);
        if (currentRole === WorkspaceRole.OWNER && owners.length === 1) {
          throw badRequest("Cannot change the role of the only owner. Make someone else an owner first.");
        }

        // The first stored OWNER ends the legacy "creator is owner" rule. Store
        // the current legacy owner(s) as OWNER first, so promoting someone
        // never silently demotes the creator.
        if (role === WorkspaceRole.OWNER && !access.hasStoredOwner) {
          for (const legacy of owners.filter((m) => m.role !== WorkspaceRole.OWNER && m.$id !== memberToUpdate.$id)) {
            await updateRole(databases, legacy.$id, WorkspaceRole.OWNER);
          }
        }
      }

      const updateData: { role?: string; designation?: string } = {};
      if (role !== undefined && role !== currentRole) updateData.role = role;
      if (designation !== undefined) updateData.designation = designation || "";
      if (Object.keys(updateData).length === 0) throw badRequest("No changes were provided");

      await updateMember(databases, memberId, updateData, role);

      const changeDescriptions = [];
      if (updateData.role !== undefined) {
        changeDescriptions.push(`Role changed from ${currentRole} to ${role}`);
      }
      if (designation !== undefined && designation !== memberToUpdate.designation) {
        changeDescriptions.push(`Designation updated`);
      }

      if (changeDescriptions.length > 0) {
        await createActivity({
          databases,
          workspaceId: memberToUpdate.workspaceId,
          userId: user.$id,
          userName: user.name,
          userEmail: user.email,
          eventCategory: EventCategory.MEMBERS,
          action: updateData.role !== undefined ? EventAction.ROLE_CHANGED : EventAction.UPDATED,
          entityType: "member",
          entityId: memberToUpdate.$id,
          description: changeDescriptions.join(", "),
          metadata: JSON.stringify(updateData)
        });
      }

      return c.json({ data: { $id: memberToUpdate.$id } });
    }
  )

export default app;
