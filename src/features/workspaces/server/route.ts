import { z } from "zod";
import { Hono } from "hono";
import { ID, Query } from "node-appwrite";
import { zValidator } from "@hono/zod-validator";
import { createActivity } from "@/features/activities/server/service";
import { EventCategory, EventAction } from "@/features/activities/types";

import { Member, MemberRole } from "@/features/members/types";
import type { Task } from "@/features/tasks/types";
import { computeTaskAnalytics } from "@/lib/analytics";
import { getRequestTimeZone } from "@/lib/server/timezone";
import { getMember } from "@/features/members/utils";

import { generateInviteCode, inviteCodeMatches, withInviteCodeFor } from "@/lib/server/invite-code";
import { sessionMiddleware } from "@/lib/session-middleware";
import { hiddenProjectIds, loadAccess, requireWorkspacePermission } from "@/lib/server/authz";
import { WorkspacePermission } from "@/lib/rbac";
import { deleteWorkspaceCascade } from "@/lib/server/cascade";
import { getDocumentOrNull, getDocumentsByIds, listAllDocuments } from "@/lib/server/documents";
import { badRequest, notFound } from "@/lib/server/errors";
import { resolveImageField } from "@/lib/server/uploads";
import { DATABASE_ID, MEMBERS_ID, TASKS_ID, WORKSPACES_ID } from "@/config";

import { Workspace } from "../types";
import { createWorkspaceSchema, updateWorkspaceSchema } from "../schemas";

const app = new Hono()
  .get("/", sessionMiddleware, async (c) => {
    const user = c.get("user");
    const databases = c.get("databases");

    const members = await listAllDocuments<Member>(databases, MEMBERS_ID, [
      Query.equal("userId", user.$id),
    ]);

    if (members.length === 0) {
      return c.json({ data: { documents: [] as Workspace[], total: 0 } });
    }

    // G6: the invite code only for members who can invite.
    const memberByWorkspace = new Map(members.map((m) => [m.workspaceId, m]));
    const workspaces = (
      await getDocumentsByIds<Workspace>(databases, WORKSPACES_ID, members.map((m) => m.workspaceId))
    )
      .sort((a, b) => b.$createdAt.localeCompare(a.$createdAt))
      .map((w) => withInviteCodeFor(w, memberByWorkspace.get(w.$id)));

    return c.json({ data: { documents: workspaces, total: workspaces.length } });
  })
  .get(
    "/:workspaceId",
    sessionMiddleware,
    async (c) => {
      const user = c.get("user");
      const databases = c.get("databases");
      const { workspaceId } = c.req.param();

      const access = await loadAccess(databases, workspaceId, user.$id);
      requireWorkspacePermission(access, WorkspacePermission.VIEW);

      const workspace = access.workspace;
      if (!workspace) throw notFound("Workspace not found");

      // The invite code is only for people who may invite.
      const data = access.can(WorkspacePermission.INVITE_MEMBERS) ? workspace : { ...workspace, inviteCode: "" };
      return c.json({ data });
    }
  )
  .get(
    "/:workspaceId/info",
    sessionMiddleware,
    zValidator("query", z.object({ inviteCode: z.string().optional() })),
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { workspaceId } = c.req.param();
      const { inviteCode } = c.req.valid("query");

      const workspace = await getDocumentOrNull<Workspace>(databases, WORKSPACES_ID, workspaceId);
      if (!workspace) throw notFound("Workspace not found");

      // Only members, or someone holding the current invite link, may see
      // a workspace's name: an ID alone reveals nothing (no IDOR).
      const isMember = !!(await getMember({ databases, workspaceId, userId: user.$id }));
      if (!isMember && !inviteCodeMatches(workspace.inviteCode, inviteCode)) {
        throw notFound("Workspace not found");
      }

      return c.json({
        data: {
          $id: workspace.$id,
          name: workspace.name,
          imageUrl: workspace.imageUrl
        }
      });
    }
  )
  .post(
    "/",
    // BUG-33: authenticate before validating, so signed-out callers get a
    // 401 and never see the request schema.
    sessionMiddleware,
    zValidator("form", createWorkspaceSchema),
    async (c) => {
      const databases = c.get("databases");
      const storage = c.get("storage");
      const user = c.get("user");

      const { name, image } = c.req.valid("form");

      // BUG-16: validated, re-typed upload or a URL from our own bucket only.
      const imageUrl = await resolveImageField(storage, image);

      const workspace = await databases.createDocument<Workspace>(
        DATABASE_ID,
        WORKSPACES_ID,
        ID.unique(),
        {
          name,
          userId: user.$id,
          imageUrl: imageUrl || undefined,
          inviteCode: generateInviteCode(6),
        },
      );

      await databases.createDocument(
        DATABASE_ID,
        MEMBERS_ID,
        ID.unique(),
        {
          userId: user.$id,
          workspaceId: workspace.$id,
          role: MemberRole.ADMIN,
        },
      );

      await createActivity({
        databases,
        workspaceId: workspace.$id,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.WORKSPACES,
        action: EventAction.CREATED,
        entityType: "workspace",
        entityId: workspace.$id,
        entityName: workspace.name,
        description: "Workspace created"
      });

      return c.json({ data: workspace });
    }
  )
  .patch(
    "/:workspaceId",
    sessionMiddleware,
    zValidator("form", updateWorkspaceSchema),
    async (c) => {
      const databases = c.get("databases");
      const storage = c.get("storage");
      const user = c.get("user");

      const { workspaceId } = c.req.param();
      const { name, image } = c.req.valid("form");

      const access = await loadAccess(databases, workspaceId, user.$id);
      requireWorkspacePermission(access, WorkspacePermission.EDIT_SETTINGS, "Only workspace admins can edit workspace settings");

      const imageUrl = await resolveImageField(storage, image, access.workspace?.imageUrl);

      const update: Record<string, unknown> = {};
      if (name !== undefined) update.name = name;
      if (imageUrl !== undefined) update.imageUrl = imageUrl;
      if (Object.keys(update).length === 0) throw badRequest("No changes were provided");

      const workspace = await databases.updateDocument<Workspace>(
        DATABASE_ID,
        WORKSPACES_ID,
        workspaceId,
        update,
      );

      await createActivity({
        databases,
        workspaceId,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.WORKSPACES,
        action: EventAction.UPDATED,
        entityType: "workspace",
        entityId: workspace.$id,
        entityName: workspace.name,
        description: "Workspace settings updated"
      });

      return c.json({ data: workspace });
    }
  )
  .delete(
    "/:workspaceId",
    sessionMiddleware,
    async (c) => {
      const databases = c.get("databases");
      const storage = c.get("storage");
      const user = c.get("user");

      const { workspaceId } = c.req.param();

      const access = await loadAccess(databases, workspaceId, user.$id);
      requireWorkspacePermission(access, WorkspacePermission.DELETE, "Only the workspace owner can delete the workspace");
      const member = access.member;

      // May be null when a previous attempt failed after deleting the
      // workspace document; the cascade then just finishes the cleanup.
      const workspace = await getDocumentOrNull<Workspace>(databases, WORKSPACES_ID, workspaceId);

      // BUG-02: delete everything that belongs to the workspace. No activity
      // entry is written afterwards, as it would be orphaned immediately.
      await deleteWorkspaceCascade(databases, storage, {
        workspaceId,
        adminMemberId: member.$id,
        imageUrl: workspace?.imageUrl,
      });

      return c.json({ data: { $id: workspaceId } });
    }
  )
  .post(
    "/:workspaceId/reset-invite-code",
    sessionMiddleware,
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");

      const { workspaceId } = c.req.param();

      const access = await loadAccess(databases, workspaceId, user.$id);
      requireWorkspacePermission(access, WorkspacePermission.INVITE_MEMBERS, "Only workspace admins can reset the invite link");

      const workspace = await databases.updateDocument<Workspace>(
        DATABASE_ID,
        WORKSPACES_ID,
        workspaceId,
        {
          inviteCode: generateInviteCode(6),
        },
      );

      await createActivity({
        databases,
        workspaceId,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.INVITES,
        action: "regenerated",
        entityType: "workspace",
        entityId: workspaceId,
        description: "Invite code regenerated"
      });

      return c.json({ data: workspace });
    }
  )
  .post(
    "/:workspaceId/join",
    sessionMiddleware,
    zValidator("json", z.object({ code: z.string().min(1) })),
    async (c) => {
      const { workspaceId } = c.req.param();
      const { code } = c.req.valid("json");

      const databases = c.get("databases");
      const user = c.get("user");

      const workspace = await getDocumentOrNull<Workspace>(databases, WORKSPACES_ID, workspaceId);
      if (!workspace) throw notFound("Workspace not found");

      const member = await getMember({
        databases,
        workspaceId,
        userId: user.$id,
      });

      if (member) {
        return c.json({ error: "Already a member" }, 400);
      }

      if (!inviteCodeMatches(workspace.inviteCode, code)) {
        return c.json({ error: "Invalid invite code" }, 400);
      }

      await databases.createDocument(
        DATABASE_ID,
        MEMBERS_ID,
        ID.unique(),
        {
          workspaceId,
          userId: user.$id,
          role: MemberRole.MEMBER,
        },
      );

      await createActivity({
        databases,
        workspaceId,
        userId: user.$id,
        userName: user.name,
        userEmail: user.email,
        eventCategory: EventCategory.MEMBERS,
        action: "joined",
        entityType: "member",
        entityId: user.$id,
        description: "Joined workspace via invite"
      });

      // G6: a new member cannot invite, so the code is not returned.
      return c.json({ data: { ...workspace, inviteCode: "" } });
    }
  )
  .get(
    "/:workspaceId/analytics",
    sessionMiddleware,
    async (c) => {
      const databases = c.get("databases");
      const user = c.get("user");
      const { workspaceId } = c.req.param();

      const access = await loadAccess(databases, workspaceId, user.$id);
      const member = access.member;

      // BUG-07: all-time counts (the cards are labelled "Total …").
      // Stories in private projects the caller cannot see are not counted.
      const hidden = await hiddenProjectIds(databases, access);
      const tasks = (await listAllDocuments<Task>(databases, TASKS_ID, [
        Query.equal("workspaceId", workspaceId),
      ])).filter((t) => !hidden.has(t.projectId));

      return c.json({
        data: computeTaskAnalytics(tasks, member.$id, { timeZone: getRequestTimeZone(c) }),
      });
    }
  )

export default app;
