# Project Improvement Log

A running log of checkpoints, so work can be resumed safely after an interruption.

## Checkpoint 0: before Phase 1 (2026-12-17)

- Branch: `improve/intelligence-and-quality`.
- HEAD: `31fdb80`, the same as `origin/improve/intelligence-and-quality`.
- `main`: `a4da226`, untouched.
- Uncommitted: `docs/PRODUCT_EVALUATION_AND_ROADMAP.md` and `docs/FEATURE_BACKLOG.md` (the evaluation). Both are kept and will be committed with Phase 1.
- Baseline:
  - tsc 0 errors;
  - lint clean;
  - build OK;
  - Vitest 151/151;
  - Playwright 53/53;
  - `npm audit --omit=dev`: 0 vulnerabilities.
- `weight` is referenced in 32 files under `src/` (162 occurrences). See Phase 1, part A.

## Phase 1 plan

1. Priority / Estimate split (backward compatible: `weight` stays the estimate, plus a new optional `priority`).
2. Done stories are never overdue.
3. Project page information architecture.
4. Dark-mode logo.
5. Server-side pagination for the stories table.
6. Story Dependency Engine: data model, API, UI, visualisation.
7. Dependencies wired into Bottlenecks, Change Impact, Handover and the AI.
8. Tests, docs, final validation.

Checkpoints are added below as each part is committed.

## Checkpoint 1: part 1 committed (`b0b8af5`)

Priority / estimate split, "done is never overdue", and server-side pagination. Vitest 173/173.

## Checkpoint 2: Phase 1 complete (2026-12-17)

- Story Dependency Engine: data model, API, graph engine, UI and map.
- Dependencies wired into the Bottleneck Finder, Change Impact, Handover and the AI assistant.
- Project page tabs and summary, and the dark-mode logo.
- Final checks:
  - tsc 0 errors;
  - lint clean;
  - Vitest 214/214 (20 files);
  - build OK;
  - Playwright 63/63;
  - `npm audit --omit=dev`: 0 vulnerabilities.
- Not pushed. No production Appwrite or environment change.
- Next: Phase 1.1 (persist AI story-plan `dependsOn`, story side panel, staging schema verification), then Phase 2 (flow metrics and the forecast). See `PHASE_1_IMPLEMENTATION_REPORT.md` §9.

## Checkpoint 3: Phase 2 (RBAC) in progress, uncommitted (2026-12-17)

Stopped because the usage limit was reached. Nothing from Phase 2 is committed or pushed.

**Done in the working tree:**
- `src/lib/rbac.ts`: the shared permission model.
  - Workspace roles OWNER, ADMIN, MEMBER and VIEWER; project roles ADMIN, MEMBER and VIEWER.
  - Granular workspace and project permissions, role defaults, inheritance (`effectiveProjectRole`) and owner rules (`canChangeWorkspaceRole`, `canRemoveWorkspaceMember`).
  - The legacy creator-is-owner rule applies until a workspace stores an OWNER.
- `src/lib/server/authz.ts`: server enforcement.
  - `loadAccess`, `loadProjectAccess` and `loadTaskAccess` load fresh access on every request (no cache, so revocation is immediate).
  - Plus `requireWorkspacePermission`, `requireProjectPermission`, `hiddenProjectIds`, `setProjectRole` and `memberProjectRole`.
  - Missing collections and attributes are tolerated.
- New collection `projectMembers` (env `NEXT_PUBLIC_APPWRITE_PROJECT_MEMBERS_ID`) and new optional `projects.isPrivate`.
- Routes converted to permissions: workspaces, members, projects, tasks, comments, search, activities, insights and dependencies.
  - `/info` IDOR fixed: it now needs membership or the invite code.
  - Field-level story permissions.
  - Private projects are filtered from every list.
  - Project-members endpoints `GET/PUT /api/projects/:id/members` and `GET /api/projects/:id/access`.
- tsc 0 errors, lint clean. Vitest 210/214.

**Next steps, in order:**
1. Update the 4 failing tests. All four are intended behaviour changes, not regressions:
   - `phase-d-status-codes.test.ts`: `/members/me` now returns `permissions`, and endpoint expectations changed;
   - `project-permissions.test.ts`: members can no longer rename projects (project admins only).

   Check each failure before changing it.
2. AI: `src/features/ai/server/route.ts` should check `WorkspacePermission.USE_AI`; the tools in `tools.ts` should use `loadAccess` and pass `hiddenProjectIds` to `loadInsightContext`, and filter `getTasks`, `getProjects` and workload by visibility.
3. Remove `requireAdmin` from `src/lib/server/access.ts` (now unused) and check `requireMember` callers.
4. UI:
   - `use-current-member` should expose `permissions`;
   - members list with a role picker (Owner/Admin/Member/Viewer, descriptions, confirmation);
   - invite-link panel;
   - project members panel on project settings (role overrides and the private toggle);
   - hide controls with no permission (story delete, edit for viewers, comment box).
5. Migration script `scripts/migrate-rbac.ts`, dry-run by default: store OWNER for creator-admins and report workspaces with no owner. Staging steps: add OWNER and VIEWER to the `members.role` enum, create `projectMembers` (attributes workspaceId, projectId, memberId, userId, role; indexes on workspaceId, projectId, memberId) and `projects.isPrivate`.
6. Tests:
   - role matrix unit tests;
   - API allowed and denied tests for each role, including a viewer editing, a member deleting a project, an admin touching an owner, the last owner, self-promotion, a removed member's session, and private-project isolation;
   - E2E for role management.
7. Docs: `docs/RBAC_ARCHITECTURE.md` and `docs/RBAC_IMPLEMENTATION_REPORT.md`, plus the staging plan schema rows.
8. Full validation (tsc, lint, Vitest, build, Playwright, audit), then commit. Do not push without approval.

## Checkpoint 4: Phase 2 resumed (2026-12-17), uncommitted

- The 4 failing tests are resolved. Three were intended rule changes (assertions updated with explanations). One was a real inconsistency: a non-member got 404 on project endpoints but 403 elsewhere; it is now 403 everywhere (BUG-21), with 404 kept for private projects inside one's own workspace. Vitest 214/214.
- AI secured:
  - the chat route requires `workspace.ai.use`;
  - context projects and stories must be visible;
  - tools are bound to the conversation's workspace and re-check access on every call;
  - private projects are filtered from every tool;
  - history is stripped of earlier tool results;
  - one chat per workspace in the browser.
- UI:
  - members page: role badges, a role picker limited to what the server allows, confirmations, an invite panel and a roles explainer;
  - project settings: a Project members panel (overrides, private toggle) and read-only settings for non-admins;
  - controls hidden per permission: story delete and edit, comments, dependencies, AI, create project and create story.
- `requireAdmin` removed.
- Next: migration script, RBAC tests (API and E2E), docs, full validation, commit.

## Checkpoint 5: Phase 2 (RBAC) complete (2026-12-17)

- Shared model (`src/lib/rbac.ts`) and server enforcement (`src/lib/server/authz.ts`) are applied across every route and every AI tool.
- Workspace and project role management UI, private projects, and the migration script (`npm run migrate:rbac`, dry run by default).
- Final checks:
  - tsc 0 errors;
  - lint clean;
  - Vitest 272/272 (22 files);
  - build OK;
  - Playwright 69/69;
  - `npm audit --omit=dev`: 0 vulnerabilities.
- Known open issues:
  - a pre-existing navigation race on the project page (reproduced on Phase 1 code); a retry in its test is documented;
  - direct Appwrite access depends on collection permissions, which are not verified.
- Committed locally, not pushed. No staging or production Appwrite change.
- Next: staging validation (`RBAC_IMPLEMENTATION_REPORT.md` §7), the navigation-race investigation, moving database access to a server key, then Phase 1.1 and Phase 3.
