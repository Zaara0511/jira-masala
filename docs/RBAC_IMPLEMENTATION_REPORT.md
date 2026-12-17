# RBAC Implementation Report (Phase 2)

- **Branch:** `improve/intelligence-and-quality`.
- **Not done:** no merge, no deploy, no push. No production Appwrite data, permissions or environment were touched. No staging project was used, because none is configured; every test ran against the local in-memory emulator.
- **Design:** see [RBAC_ARCHITECTURE.md](RBAC_ARCHITECTURE.md).

## 1. Problems found in the audit (before Phase 2)

| # | Problem | Severity |
|---|---|---|
| 1 | Only two roles (ADMIN, MEMBER). No read-only role, and no project-level roles | High (missing capability) |
| 2 | Any admin could demote or remove any other admin, including the workspace creator. There was no owner concept | High |
| 3 | Every member could edit every project's settings, delete any story, and edit any story field | Medium |
| 4 | Permission checks were hard-coded `requireMember` / `requireAdmin` calls in each route, and the UI used a single `isAdmin` flag | Medium (maintainability) |
| 5 | `GET /api/workspaces/:id/info` returned a workspace's name and icon to **any signed-in user who knew the ID** (IDOR) | Medium |
| 6 | The workspace invite code was returned to every member | Low |
| 7 | AI tools accepted any workspace ID the model produced (any workspace the user belonged to), and the chat history fed earlier tool results back to the model | Medium |
| 8 | The app uses the user's session for database calls, so collection permissions in Appwrite decide whether a user can bypass the API entirely. This cannot be verified or fixed from code alone | **High, open** (see §6) |

## 2. What was implemented

**Already in place when this session resumed (checkpoint 3):**
- `src/lib/rbac.ts` and `src/lib/server/authz.ts`;
- the `projectMembers` collection and `projects.isPrivate`;
- permission checks in the workspaces, members, projects, tasks, comments, search, activities, insights and dependencies routes;
- the `/info` IDOR fix;
- the project-members API.

**Implemented in this session:**

1. **The four failing tests.**
   - Three reflected intended rule changes; their assertions were updated, with an explanation in each.
   - **One was a real inconsistency:** non-members got 404 on project endpoints but 403 elsewhere. It is now 403 everywhere, as documented for BUG-21, with 404 reserved for private projects inside one's own workspace.
2. **AI authorization.**
   - The chat route requires `workspace.ai.use`, so viewers have no assistant. Context project and story IDs are used only if visible.
   - Every tool re-loads access through the shared model on each call, is bound to the conversation's workspace, and filters private projects.
   - Earlier tool results are stripped from the history the browser sends, and the browser keeps one conversation per workspace.
   - Insight tools use their specific permissions (insights, handover).
3. **Workspace role management UI** (Members page):
   - role badges and "Your role";
   - a role picker that offers only changes the server will accept;
   - a confirmation dialog for each role change and removal;
   - leaving the workspace (redirects home);
   - an invite panel (copy, and reset with confirmation) for people who can invite;
   - a "What can each role do?" matrix.
4. **Project role management UI** (Project settings):
   - a Project members panel showing each person's effective role and where it comes from (workspace admin, project role, workspace default, or no access);
   - per-project role overrides, including "Workspace default";
   - a private/visible toggle with confirmation;
   - read-only settings and no delete for people without permission.
5. **Permission-aware UI everywhere:**
   - edit and delete story;
   - the story page (Edit, description, comment box, dependency controls);
   - the AI assistant button;
   - create project and create story buttons;
   - workspace settings (invite section for inviters only; danger zone for owners only).
6. **A bug found by the E2E tests:** the Next.js API route did not export `PUT`, so changing a project role failed with 405 in the real app. The API tests call the Hono app directly and could not see it. Fixed.
7. **Hidden blockers.** A dependency on a story in a hidden private project is no longer listed, but the story still counts as blocked (`hiddenOpenBlockers`) instead of wrongly showing "Not blocked".
8. **Migration:** `npm run migrate:rbac`.
   - Dry run by default and idempotent. Requires an explicit local, staging or production target, and production writes need the project ID typed in.
   - It never elevates anyone except the explicit `--promote-oldest-admin` case.
   - It reports unknown roles and orphaned project roles.
9. **Cleanup:** removed `requireAdmin`.

## 3. Files and collections changed (Phase 2 in total)

**New files:**
- `src/lib/rbac.ts`
- `src/lib/server/authz.ts`
- `src/features/members/api/use-current-member.ts` (rewritten)
- `src/features/projects/api/use-project-access.ts` and `use-project-members.ts`
- `src/features/projects/components/project-members-panel.tsx`
- `src/features/tasks/hooks/use-can-create-stories.ts`
- `scripts/rbac-migration.ts` and `scripts/migrate-rbac.ts`
- `tests/unit/rbac.test.ts`, `tests/api/rbac.test.ts`, `tests/e2e/rbac.spec.ts`
- `docs/RBAC_ARCHITECTURE.md` and this report

**Changed:**
- **Routes:** workspaces, members, projects, tasks, comments, search, activities, insights, dependencies, and the AI chat route and tools.
- **Route plumbing:** `src/app/api/[[...route]]/route.ts` (PUT), `cascade.ts`, `access.ts`.
- **Types:** member, project and workspace types.
- **Components:** the members list, workspace settings, project settings and edit form, the join page, task actions, the story page components, the dependencies panel, the AI assistant, the sidebar projects list, the dashboard, and the view switcher.
- **Configuration:** `config.ts`, `.env.example`, the test environments, `package.json` (`migrate:rbac`), and the staging plan schema table.

**Appwrite schema.** All changes are additive, and **none have been applied anywhere real**:

| Change | Status |
|---|---|
| `members.role` enum gains OWNER and VIEWER | Not applied. Until it is, assigning those roles returns 409 with an explanation |
| New collection `projectMembers` plus indexes | Not applied. Reads treat it as empty |
| New attribute `projects.isPrivate` (boolean, default false) | Not applied. Making a project private returns 409 until it exists |
| New index `members (workspaceId, role)` | Not applied (performance only) |
| New environment variable `NEXT_PUBLIC_APPWRITE_PROJECT_MEMBERS_ID` | Not set |

## 4. Tests executed and results

Final run on 2026-12-17, local machine, emulator only.

| Check | Before Phase 2 | Final |
|---|---|---|
| TypeScript | 0 errors | **0 errors** |
| ESLint | clean | **clean** |
| Vitest (unit + API) | 214 / 214 | **272 / 272** (22 files) |
| Production build | OK | **OK** |
| Playwright | 63 / 63 | **69 / 69** |
| `npm audit --omit=dev` | 0 | **0 vulnerabilities** |

**New tests:**
- **`tests/unit/rbac.test.ts`** (24 tests): the permission matrix for every workspace and project role; inheritance and overrides; private projects; the legacy owner rule; unknown roles; role-change and removal rules; self-promotion; AI history sanitization.
- **`tests/api/rbac.test.ts`** (34 tests), allowed and denied for every role:
  - a viewer is refused every write, the AI and handover;
  - a member can work but cannot delete, edit settings or manage people;
  - a project admin override works on its project only, with no workspace powers;
  - a viewer raised and a member lowered per project;
  - private-project isolation across lists, search, analytics, direct IDs, comments and assignment;
  - a hidden blocker;
  - owner protections: admin versus owner, self-promotion, the last owner, a safe second owner;
  - the schema-not-ready error (409);
  - revocation on the next request, for a removed member's session, a demotion and project roles;
  - cross-workspace IDs, the `/info` IDOR and the invite code;
  - comment moderation;
  - AI tools: private filtering, workspace binding, revocation mid-conversation, viewer refusal, and that proposals still go through the permission-checked API;
  - the migration: plan, apply, idempotency, no silent elevation, the explicit promotion flag, existing users still working.
- **`tests/e2e/rbac.spec.ts`** (6 tests):
  - an owner changes a member to Viewer, and the viewer's UI becomes read-only (and a direct write gets 403);
  - an admin sees no owner controls;
  - a member sees no invite link or role controls and can leave;
  - the roles explainer;
  - project role override plus making a project private, after which a viewer can create stories in one project and cannot see the private one (404);
  - read-only project settings for a member.
- **Mutation check:** temporarily granting viewers edit and delete made 5 RBAC tests fail; restoring it made them pass. The tests do detect weakened rules.

**Existing tests updated on purpose:**
- `phase-d-status-codes`: delete-workspace is owner-only; `/members/me` returns OWNER plus `permissions`.
- `project-permissions`: renaming needs project admin, and a member who creates a project administers it.

### 4.1 Playwright

The final full run passed **69/69**: the 63 existing tests plus the 6 new RBAC journeys. The one flaky test (see §5) passed 10/10 in repeated runs with the documented retry.

## 5. Known issues

- **Navigation race (pre-existing, not caused by RBAC).** On the project page, clicking a story link in the Risks and bottlenecks panel sometimes starts a client-side navigation that never commits. The trace shows the route's code and data loading, then nothing. It was reproduced in 5 of 10 runs on the **committed Phase 1 code** in a separate worktree, so Phase 2 did not cause it.
  - Waiting for network idle did not help; a minimal reproduction passed 6/6.
  - The root cause is not found. The suspects are Next 15 / React 19 transition handling on this page.
  - The E2E test now checks the link's exact `href`, and retries the click within 15 s, with a comment pointing here.
  - **Open bug:** to be investigated separately.

## 6. Remaining security limitations

1. **Direct Appwrite access (most important).** Database calls run with the user's Appwrite session. If the collections grant the `users` role read or write, a signed-in user can call the Appwrite REST API directly and bypass every rule above. **This is the true security boundary and it has not been verified.** Before production:
   - inspect collection permissions on staging (`docs/STAGING_VERIFICATION_PLAN.md` §5.5);
   - preferably, move database access to a server API key and remove user-level collection permissions.

   Until then, "users cannot bypass permissions through direct requests" holds only for the **app's API**.
2. **Not atomic.** Appwrite has no transactions. The last-owner check and the write are separate calls, so two owners demoting each other at the same moment could, in theory, both succeed.
3. **Notifications** sent before access was removed remain visible to their recipient.
4. **UI approximation.** Workspace-wide "New story" buttons appear for everyone but viewers. The API decides per project.
5. **Rate limiting** on role changes and invites is still absent (this applies app-wide).

## 7. Staging validation required

None of this is verified on real Appwrite yet. On a separate staging project:

1. Apply the schema changes in §3, then set `NEXT_PUBLIC_APPWRITE_PROJECT_MEMBERS_ID` and rebuild.
2. `RBAC_MIGRATION_TARGET=staging npm run migrate:rbac`: review the plan, then run it with `--apply`. Run it again and confirm it plans nothing.
3. Confirm on real Appwrite:
   - `Query.equal("role","OWNER")` and the enum update;
   - `Query.notEqual("projectId", …)` repeated across several hidden projects, combined with pagination;
   - deterministic `projectMembers` IDs and their 409/update behaviour;
   - that a missing `isPrivate` reads as false.
4. Sign in as an owner, an admin, a member and a viewer, and repeat the E2E scenarios by hand, including a viewer's direct `PATCH /api/tasks/:id` (expect 403).
5. **Direct Appwrite check:** with a member's session, call the Appwrite REST API directly, for example `PATCH /v1/databases/{db}/collections/{tasks}/documents/{id}`. **Expect it to be denied.** If it succeeds, the collection permissions must be tightened before production.
6. With a real model, ask the assistant about a private project you cannot see. It should answer that the project is not found, and should not use stale data from history.

## 8. Git status

Phase 2 is committed locally at the end of this session (see the improvement log). It is **not pushed**, `main` is untouched, and nothing is deployed.
