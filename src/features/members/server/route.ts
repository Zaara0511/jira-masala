import { z } from "zod";
import { Hono } from "hono";
import { Query } from "node-appwrite";
import { zValidator } from "@hono/zod-validator";

import { createAdminClient } from "@/lib/appwrite";
import { DATABASE_ID, MEMBERS_ID } from "@/config";
import { sessionMiddleware } from "@/lib/session-middleware";
import { requireAdmin, requireMember } from "@/lib/server/access";
import { getDocumentOrNull, getUserSummaries, listAllDocuments } from "@/lib/server/documents";
import { badRequest, forbidden, notFound } from "@/lib/server/errors";

import { createActivity } from "@/features/activities/server/service";
import { EventCategory, EventAction } from "@/features/activities/types";

import { Member, MemberRole } from "../types";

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

      await requireMember(databases, workspaceId, user.$id);

      const members = await listAllDocuments<Member>(databases, MEMBERS_ID, [
        Query.equal("workspaceId", workspaceId),
      ]);
      const names = await getUserSummaries(users, members.map((m) => m.userId));

      const populatedMembers = members.map((member) => {
        const summary = names.get(member.userId) ?? { name: "Unknown user", email: "" };
        return { ...member, name: summary.name, email: summary.email };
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
      // BUG-21: lets the UI hide admin-only controls from members.
      const databases = c.get("databases");
      const user = c.get("user");
      const { workspaceId } = c.req.valid("query");

      const member = await requireMember(databases, workspaceId, user.$id);

      return c.json({ data: { $id: member.$id, role: member.role, userId: member.userId } });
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

      const member = await requireMember(databases, memberToDelete.workspaceId, user.$id);

      // Members may leave; only admins may remove someone else.
      if (member.$id !== memberToDelete.$id && member.role !== MemberRole.ADMIN) {
        throw forbidden("Only workspace admins can remove other members");
      }

      const allMembersInWorkspace = await listAllDocuments<Member>(databases, MEMBERS_ID, [
        Query.equal("workspaceId", memberToDelete.workspaceId),
      ]);

      if (allMembersInWorkspace.length === 1) {
        throw badRequest("Cannot delete the only member");
      }

      // Never leave a workspace without an admin.
      const admins = allMembersInWorkspace.filter((m) => m.role === MemberRole.ADMIN);
      if (memberToDelete.role === MemberRole.ADMIN && admins.length === 1) {
        throw badRequest("Cannot remove the only admin. Make someone else an admin first.");
      }

      await databases.deleteDocument(DATABASE_ID, MEMBERS_ID, memberId);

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
        description: "Member removed from workspace"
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
        role: z.nativeEnum(MemberRole).optional(),
        designation: z.string().trim().max(100).optional().nullable(),
      })
    ),
    async (c) => {
      const { memberId } = c.req.param();
      const { role, designation } = c.req.valid("json");
      const user = c.get("user");
      const databases = c.get("databases");

      const memberToUpdate = await getDocumentOrNull<Member>(databases, MEMBERS_ID, memberId);
      if (!memberToUpdate) throw notFound("Member not found");

      const member = await requireMember(databases, memberToUpdate.workspaceId, user.$id);
      requireAdmin(member, "change member roles or designations");

      const allMembersInWorkspace = await listAllDocuments<Member>(databases, MEMBERS_ID, [
        Query.equal("workspaceId", memberToUpdate.workspaceId),
      ]);

      if (role && role !== memberToUpdate.role && allMembersInWorkspace.length === 1) {
        throw badRequest("Cannot downgrade the only member");
      }

      const admins = allMembersInWorkspace.filter((m) => m.role === MemberRole.ADMIN);
      if (role === MemberRole.MEMBER && memberToUpdate.role === MemberRole.ADMIN && admins.length === 1) {
        throw badRequest("Cannot downgrade the only admin");
      }

      const updateData: { role?: MemberRole; designation?: string } = {};
      if (role !== undefined) updateData.role = role;
      if (designation !== undefined) updateData.designation = designation || "";
      if (Object.keys(updateData).length === 0) throw badRequest("No changes were provided");

      await databases.updateDocument(DATABASE_ID, MEMBERS_ID, memberId, updateData);

      const changeDescriptions = [];
      if (role !== undefined && role !== memberToUpdate.role) {
        changeDescriptions.push(`Role changed from ${memberToUpdate.role} to ${role}`);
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
          action: role !== undefined && role !== memberToUpdate.role ? EventAction.ROLE_CHANGED : EventAction.UPDATED,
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
