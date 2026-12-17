import { describe, expect, it } from "vitest";

import {
  canChangeWorkspaceRole,
  canRemoveWorkspaceMember,
  effectiveProjectRole,
  effectiveWorkspaceRole,
  projectCan,
  ProjectPermission as PP,
  ProjectRole,
  workspaceCan,
  WorkspacePermission as WP,
  WorkspaceRole,
} from "@/lib/rbac";
import { sanitizeHistory } from "@/features/ai/server/route";

const { OWNER, ADMIN, MEMBER, VIEWER } = WorkspaceRole;

describe("workspace role permissions", () => {
  const matrix: Array<[WP, WorkspaceRole[]]> = [
    [WP.VIEW, [OWNER, ADMIN, MEMBER, VIEWER]],
    [WP.VIEW_INSIGHTS, [OWNER, ADMIN, MEMBER, VIEWER]],
    [WP.CREATE_PROJECT, [OWNER, ADMIN, MEMBER]],
    [WP.USE_AI, [OWNER, ADMIN, MEMBER]],
    [WP.GENERATE_HANDOVER, [OWNER, ADMIN, MEMBER]],
    [WP.EDIT_SETTINGS, [OWNER, ADMIN]],
    [WP.INVITE_MEMBERS, [OWNER, ADMIN]],
    [WP.REMOVE_MEMBERS, [OWNER, ADMIN]],
    [WP.CHANGE_ROLES, [OWNER, ADMIN]],
    [WP.DELETE_PROJECTS, [OWNER, ADMIN]],
    [WP.DELETE, [OWNER]],
    [WP.TRANSFER_OWNERSHIP, [OWNER]],
  ];
  it.each(matrix)("%s is granted exactly to %j", (permission, allowed) => {
    for (const role of [OWNER, ADMIN, MEMBER, VIEWER]) {
      expect(workspaceCan(role, permission), `${role} ${permission}`).toBe(allowed.includes(role));
    }
  });
  it("no role means no permission", () => {
    expect(workspaceCan(undefined, WP.VIEW)).toBe(false);
  });
});

describe("project role permissions", () => {
  it("viewers only read; members work on stories; admins also delete, moderate and manage", () => {
    expect(projectCan(ProjectRole.VIEWER, PP.VIEW_STORIES)).toBe(true);
    for (const p of [PP.CREATE_STORIES, PP.EDIT_STORIES, PP.CHANGE_STATUS, PP.COMMENT, PP.MANAGE_DEPENDENCIES]) {
      expect(projectCan(ProjectRole.VIEWER, p)).toBe(false);
      expect(projectCan(ProjectRole.MEMBER, p)).toBe(true);
    }
    for (const p of [PP.DELETE_STORIES, PP.MODERATE_COMMENTS, PP.MANAGE_MEMBERS, PP.EDIT_SETTINGS]) {
      expect(projectCan(ProjectRole.MEMBER, p)).toBe(false);
      expect(projectCan(ProjectRole.ADMIN, p)).toBe(true);
    }
    expect(projectCan(null, PP.VIEW)).toBe(false);
  });
});

describe("inheritance and overrides", () => {
  it("workspace owners and admins administer every project; overrides cannot lower them", () => {
    expect(effectiveProjectRole({ workspaceRole: OWNER, projectRole: "VIEWER" })).toBe(ProjectRole.ADMIN);
    expect(effectiveProjectRole({ workspaceRole: ADMIN, isPrivate: true })).toBe(ProjectRole.ADMIN);
  });
  it("members and viewers inherit unless overridden; overrides can raise or lower", () => {
    expect(effectiveProjectRole({ workspaceRole: MEMBER })).toBe(ProjectRole.MEMBER);
    expect(effectiveProjectRole({ workspaceRole: VIEWER })).toBe(ProjectRole.VIEWER);
    expect(effectiveProjectRole({ workspaceRole: VIEWER, projectRole: "ADMIN" })).toBe(ProjectRole.ADMIN);
    expect(effectiveProjectRole({ workspaceRole: MEMBER, projectRole: "VIEWER" })).toBe(ProjectRole.VIEWER);
  });
  it("private projects need an explicit role", () => {
    expect(effectiveProjectRole({ workspaceRole: MEMBER, isPrivate: true })).toBeNull();
    expect(effectiveProjectRole({ workspaceRole: VIEWER, projectRole: "MEMBER", isPrivate: true })).toBe(ProjectRole.MEMBER);
  });
  it("an unknown project role value is ignored, never trusted", () => {
    expect(effectiveProjectRole({ workspaceRole: MEMBER, projectRole: "SUPERUSER" })).toBe(ProjectRole.MEMBER);
  });
});

describe("stored role → workspace role", () => {
  const ws = { userId: "creator" };
  it("the creator stored as ADMIN is owner until an OWNER is stored", () => {
    expect(effectiveWorkspaceRole({ role: "ADMIN", userId: "creator" }, ws)).toBe(OWNER);
    expect(effectiveWorkspaceRole({ role: "ADMIN", userId: "creator" }, ws, true)).toBe(ADMIN);
    expect(effectiveWorkspaceRole({ role: "ADMIN", userId: "other" }, ws)).toBe(ADMIN);
  });
  it("a creator demoted to MEMBER is not owner; unknown roles get the least privilege", () => {
    expect(effectiveWorkspaceRole({ role: "MEMBER", userId: "creator" }, ws)).toBe(MEMBER);
    expect(effectiveWorkspaceRole({ role: "ROOT", userId: "x" }, ws)).toBe(VIEWER);
    expect(effectiveWorkspaceRole({ role: null, userId: "x" }, ws)).toBe(VIEWER);
  });
});

describe("role changes and removal", () => {
  it("only owners touch owners; admins manage everyone else", () => {
    expect(canChangeWorkspaceRole(ADMIN, MEMBER, ADMIN, false)).toBe(true);
    expect(canChangeWorkspaceRole(ADMIN, MEMBER, VIEWER, false)).toBe(true);
    expect(canChangeWorkspaceRole(ADMIN, OWNER, ADMIN, false)).toBe(false);
    expect(canChangeWorkspaceRole(ADMIN, MEMBER, OWNER, false)).toBe(false);
    expect(canChangeWorkspaceRole(OWNER, ADMIN, OWNER, false)).toBe(true);
    expect(canChangeWorkspaceRole(MEMBER, VIEWER, MEMBER, false)).toBe(false);
  });
  it("nobody raises their own role", () => {
    expect(canChangeWorkspaceRole(ADMIN, ADMIN, OWNER, true)).toBe(false);
    expect(canChangeWorkspaceRole(MEMBER, MEMBER, ADMIN, true)).toBe(false);
    expect(canChangeWorkspaceRole(ADMIN, ADMIN, MEMBER, true)).toBe(true); // stepping down is fine
  });
  it("admins remove members but not owners", () => {
    expect(canRemoveWorkspaceMember(ADMIN, MEMBER)).toBe(true);
    expect(canRemoveWorkspaceMember(ADMIN, OWNER)).toBe(false);
    expect(canRemoveWorkspaceMember(OWNER, OWNER)).toBe(true);
    expect(canRemoveWorkspaceMember(MEMBER, VIEWER)).toBe(false);
  });
});

describe("AI history sanitization", () => {
  it("drops earlier tool calls and results, keeping only text", () => {
    const history = [
      { role: "user", parts: [{ type: "text", text: "what is blocked?" }] },
      { role: "assistant", parts: [{ type: "tool-getTasks", output: { secret: "private project data" } }, { type: "text", text: "Two stories." }] },
      { role: "assistant", parts: [{ type: "tool-getProjects", output: [] }] },
    ];
    const clean = sanitizeHistory(history) as Array<{ parts: Array<{ type: string }> }>;
    expect(clean).toHaveLength(2);
    expect(JSON.stringify(clean)).not.toContain("private project data");
    expect(clean[1].parts).toEqual([{ type: "text", text: "Two stories." }]);
  });
});
