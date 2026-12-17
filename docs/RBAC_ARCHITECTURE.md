# RBAC Architecture

How Jira Masala decides who can do what. The code is the source of truth:

- `src/lib/rbac.ts`: the model (roles, permissions, inheritance, owner rules). Pure, shared by server and UI.
- `src/lib/server/authz.ts`: server enforcement (loading access, require-helpers, private-project filtering).

## 1. Role hierarchy

**Workspace roles** (stored on `members.role`):

| Role | Summary |
|---|---|
| **Owner** | Full control, including deleting the workspace and managing owners. A workspace always has at least one owner |
| **Admin** | Settings, invites, members and roles, and every project. Cannot delete the workspace, change owners, or make anyone an owner |
| **Member** | Creates projects and works on stories in the projects they can access. Uses the AI assistant and handover briefs |
| **Viewer** | Read-only: projects, stories, insights and activity. No AI assistant |

**Project roles** (optional, per project, in `projectMembers`):

| Role | Summary |
|---|---|
| **Project admin** | Project settings, project members and privacy, deleting stories, moderating comments |
| **Project member** | Creates, edits, assigns and plans stories, changes status, comments, manages dependencies |
| **Project viewer** | Read-only access to the project |

A person can have a different role in each project. For example, a project admin of A, a viewer of B, and a member of C (inheriting their workspace role).

## 2. Inheritance

The effective project role is decided by `effectiveProjectRole()`. The first rule that applies wins:

1. A workspace **Owner or Admin** is always **Project admin**. A project role cannot lower them, so a project can never lock out its administrators.
2. An **explicit project role** applies, whether it raises or lowers access.
3. A **private project** gives **no access** (the API answers 404, revealing nothing).
4. Otherwise a workspace **Member** is a **Project member**, and a workspace **Viewer** is a **Project viewer**.

A project role never changes workspace permissions. A Project admin of A cannot change workspace roles, delete projects or touch owners.

**Legacy data:** stored roles were only ADMIN and MEMBER. Until a workspace has a stored OWNER, its creator (`workspace.userId`) who is still ADMIN is treated as the owner (`effectiveWorkspaceRole`). This gives no new powers: ADMINs could already do everything except manage owners. The first explicit promotion to OWNER also stores the creator as OWNER, so nobody is silently demoted. Unknown role values are treated as Viewer.

## 3. Permission matrix

### Workspace permissions

| Permission | Owner | Admin | Member | Viewer |
|---|:-:|:-:|:-:|:-:|
| `workspace.view`, `workspace.members.view`, `workspace.insights.view`, `workspace.activity.view` | ✓ | ✓ | ✓ | ✓ |
| `workspace.projects.create`, `workspace.ai.use`, `workspace.handover.generate` | ✓ | ✓ | ✓ | |
| `workspace.settings.edit`, `workspace.members.invite`, `workspace.members.remove`, `workspace.members.changeRole`, `workspace.projects.delete`, `workspace.admin.access`, `workspace.integrations.manage`* | ✓ | ✓ | | |
| `workspace.delete`, `workspace.ownership.transfer` | ✓ | | | |

### Project permissions (by effective project role)

| Permission | Project admin | Project member | Project viewer |
|---|:-:|:-:|:-:|
| `project.view`, `project.analytics.view`, `story.view` | ✓ | ✓ | ✓ |
| `story.create`, `story.edit`, `story.assign`, `story.planning.edit` (due date, priority, estimate), `story.status.change`, `story.dependencies.manage`, `comment.create` | ✓ | ✓ | |
| `story.delete`, `comment.moderate`, `project.members.manage`, `project.settings.edit` (incl. private), `project.workflows.manage`* | ✓ | | |

\* Reserved for features that do not exist yet. They are defined so future work slots in.

**Role-change rules** (`canChangeWorkspaceRole`, `canRemoveWorkspaceMember`):
- Only owners create, change or remove owners.
- Admins manage Admin, Member and Viewer.
- Nobody raises their own role. Stepping down is allowed.
- The last owner cannot be demoted, removed, or leave.
- Anyone may leave, unless they are the last owner.

## 4. Enforcement architecture

```
request → sessionMiddleware (401 if no session)
        → loadAccess / loadProjectAccess / loadTaskAccess   (fresh from the DB, no cache)
        → requireWorkspacePermission / requireProjectPermission
        → handler (IDs are re-validated against the stored workspace and project)
```

**Status codes:**
- **401:** no session.
- **403:** not a member of the workspace, or a member without the permission.
- **404:** a missing resource, or a private project (or a story or comment in one) that the caller cannot see. Its existence is not revealed to other workspace members.
- **400:** a reference into another workspace, or an invalid role change.

**No caching:** every request reloads the member, the workspace, the explicit project roles and the owner check. Removing someone, or changing their role, applies to their very next request, including an already-open session and an ongoing AI conversation (tools re-check on every call).

**Lists never leak private projects.** Story lists (paginated, with `notEqual` filters), the projects list, search, workspace analytics, activity, insights, dependency graphs and AI tools all exclude projects the caller cannot see.

**Field-level story rules** apply on `PATCH /api/tasks/:id`:
- name or description needs `story.edit`;
- status needs `story.status.change`;
- assignee needs `story.assign`;
- due date, priority or estimate need `story.planning.edit`;
- moving to another project needs `story.edit` here and `story.create` there.

An assignee must be able to see the story's project.

**AI assistant:**
- The chat route requires `workspace.ai.use`. Context project and story IDs are used only if they are visible.
- Every tool is bound to the conversation's workspace. A model-supplied ID for another workspace is refused, even one the user belongs to.
- Every tool re-loads access on each call and filters private projects.
- Earlier tool results are stripped from the history the browser sends, so the model must re-fetch under current permissions.
- The browser keeps one conversation per workspace.
- The AI cannot write: proposals become changes only when the user clicks Apply, which calls the normal permission-checked API.

**UI:**
- `useCurrentMember().can(…)` and `useProjectAccess().can(…)` use the same model to hide controls.
- Hiding is a convenience. The server is the security boundary, and direct API calls are tested.

## 5. Data model

| Collection / attribute | Purpose |
|---|---|
| `members.role` | Workspace role. The enum must be extended to `OWNER, ADMIN, MEMBER, VIEWER` |
| `projectMembers` (new) | `workspaceId`, `projectId`, `memberId`, `userId`, `role` (`ADMIN`/`MEMBER`/`VIEWER`). The document ID is derived from (project, member), so concurrent writes converge on one document. Indexes: workspaceId, projectId, memberId, and (workspaceId, memberId) |
| `projects.isPrivate` (new, boolean, default false) | Private projects need an explicit project role (or workspace admin) |

**Cascades:**
- deleting a member deletes their project roles;
- deleting a project deletes its project roles;
- deleting a workspace deletes all of them.

**Missing collection or attribute:**
- reads treat a missing `projectMembers` as empty and a missing `isPrivate` as public;
- writes that need them return 409 or 503 with an explanation;
- storing OWNER or VIEWER before the enum is extended returns 409 "not available on this server yet".

## 6. Migration

`npm run migrate:rbac` (script `scripts/migrate-rbac.ts`, logic in `scripts/rbac-migration.ts`). It is **dry-run by default**.

| Finding | Action |
|---|---|
| Creator stored as ADMIN, no stored OWNER | `STORE_OWNER`: store OWNER (no new powers) |
| No owner at all (creator left or was demoted) | Reported. `--promote-oldest-admin` makes the oldest admin owner. This adds powers, so it never happens without the flag |
| Unknown role value | Reported only (runtime treats it as Viewer) |
| Project role pointing at a missing or foreign member or project | Reported only |

It is idempotent: a second run plans nothing.

**Target safety:**
- `RBAC_MIGRATION_TARGET=local|staging|production` is required and is printed with the endpoint and project ID before anything else;
- production writes also need `--confirm-production=<projectId>`.

**Order on staging, then production** (production only after staging passes and with explicit approval):
1. Extend `members.role` to include OWNER and VIEWER.
2. Create `projectMembers` with its attributes and indexes, and add `projects.isPrivate` (default false).
3. Set `NEXT_PUBLIC_APPWRITE_PROJECT_MEMBERS_ID` and rebuild.
4. `RBAC_MIGRATION_TARGET=staging npm run migrate:rbac`: review the plan. Then add `--apply`.
5. Run the checks in [RBAC_IMPLEMENTATION_REPORT.md](RBAC_IMPLEMENTATION_REPORT.md) §7.

**Rollback:**
- Code: redeploy the previous build. It treats OWNER and VIEWER as unknown roles, so set any stored OWNER back to ADMIN and any VIEWER back to MEMBER first (the migration prints the IDs it changed).
- Data: the new collection and attribute can stay.

## 7. Adding a new permission

1. Add the key to `WorkspacePermission` or `ProjectPermission` in `src/lib/rbac.ts`.
2. Grant it in `WORKSPACE_ROLE_PERMISSIONS` or `PROJECT_ROLE_PERMISSIONS`. Grant it to as few roles as make sense.
3. Enforce it in the route with `requireWorkspacePermission` or `requireProjectPermission`, loading access with `loadAccess`, `loadProjectAccess` or `loadTaskAccess`. Never trust an ID or role from the request.
4. If the route returns lists, filter with `hiddenProjectIds`.
5. If an AI tool reads the data, call `checkWorkspaceAccess(workspaceId, permission)` in the tool and pass `hiddenProjectIds` to the insight loaders.
6. Hide the UI control with `useCurrentMember().can(…)` or `useProjectAccess().can(…)`.
7. Add an allowed and a denied case to `tests/api/rbac.test.ts`, and a row to `tests/unit/rbac.test.ts`.
8. If you add a new HTTP method to the API, export it in `src/app/api/[[...route]]/route.ts`. PUT was missing, which only the end-to-end tests caught.

## 8. Security considerations and limits

- **Direct Appwrite access.** The app uses the user's session for database calls. If Appwrite collection permissions grant `users` read or write, a user can call Appwrite directly and bypass all of the above. This **must** be checked and tightened on staging (see `docs/STAGING_VERIFICATION_PLAN.md` §5.5). The robust fix is to move database access to a server API key and close the collections to users. It is not done in this phase, because it is an infrastructure change that needs staging first.
- **Not atomic.** The last-owner check and the write are separate calls; Appwrite has no transactions. Two owners demoting each other at the same instant could, in theory, both succeed. This is documented, not solved.
- **Hidden blockers.** A dependency on a story in a hidden private project is left out of insights, so a story may look unblocked to someone who cannot see its blocker. The story's own Dependencies panel still counts it (`hiddenOpenBlockers`).
- **Notifications** already sent before access was removed stay in the recipient's list. They include the story name, which the recipient could see when the notification was created.
- **Approximation in the UI.** "New story" buttons are shown workspace-wide to everyone except Viewers. A Viewer raised in one project creates stories from that project's page. The API decides in every case.
