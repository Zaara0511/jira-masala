# Jira Masala: QA audit, fixes and verification

| | |
|---|---|
| **QA audit** | "Jira Masala QA test report" (live site, 2026-12-15): 33 confirmed defects, 12 potential issues |
| **Fixed on branch** | `fix/qa-audit-and-reliability`, based on `main` @ `a4da226` |
| **Status** | All 33 defects fixed, each with a regression test. The potential issues are resolved or documented below, and decisions still needed are listed in [Unresolved](#unresolved-issues-and-limits) |
| **Verification** | `tsc` 0 errors · ESLint 0 warnings · `next build` OK · Vitest 74/74 · Playwright 28/28 |

> **Read the limits first.** Every automated test runs against an **in-memory Appwrite emulator** (`tests/emulator/`), not a real Appwrite project, and the AI tests use a **scripted model**, not OpenAI or Gemini. No Appwrite credentials were available, and Docker was not running, so a self-hosted Appwrite was not an option. The emulator reproduces the Appwrite behaviour these defects depend on, but it is not Appwrite. Before release, run a smoke test against a staging Appwrite project. See [Unresolved issues and limits](#unresolved-issues-and-limits).

---

## 1. How the fixes were verified

### Test suites added (the repository had no tests)

| Suite | Command | What it runs |
|---|---|---|
| Unit | `npm run test:unit` | Pure logic: dates and timezones (`tests/unit/dates.test.ts`) |
| API | `npm run test:api` | The real Hono app and route handlers, using the real `node-appwrite` SDK against the emulator. Includes multiple users and workspaces, missing permissions, invalid IDs, empty data, concurrent requests and timezone boundaries |
| E2E | `npm run test:e2e` | A production build (`.next-e2e`) in Chromium, served against the emulator over HTTP, with the scripted AI model. Asia/Calcutta timezone, like the QA run |
| All unit + API | `npm test` | |

The emulator reproduces the Appwrite behaviour the defects depend on: `document_not_found` (404) and `document_already_exists` (409) errors, the **default page size of 25**, `equal` with an array as IN, word-prefix full-text search, a maximum of 100 values per query, custom document ID rules, and datetime normalisation (`…+00:00`). Tests seed data through emulator hooks and assert against the stored documents, not only against API responses.

### Reproduce → fix → verify

1. **The original code reproduces the defects.** The API suite was run against an untouched checkout of `main` (`a4da226`), with only a test shim that exports its Hono app: **34 of 40 tests fail**, each for the reason in the QA report (for example `expected 200 to be 400` for cross-workspace references, and `expected 1 to be 0` tasks left after deleting a project). The 6 that pass are controls ("valid input still works") and the new orphan script. The Phase B and C test files import new modules, so they cannot load against `main`. For those, a probe that uses only interfaces present in both versions was run on both: **6 of 6 fail on `main`** (BUG-05, 07, 09, 10, 11, 15) and pass on the branch.
2. **UI defects** (Phase E) were reproduced in the browser before the fix where they could be measured. For example, BUG-28's 130 px jump was measured on a build without the fix, and BUG-30's reset to Table was observed when navigating without `?task-view`. Where an E2E test relies on markup the fix added (an accessible name, for instance), the live QA report is the evidence of the original defect.
3. **Final run on the branch:** tsc, ESLint, `next build`, 74 Vitest tests and 28 Playwright tests all pass. (The baseline run above used the 40 API tests that existed at that point; the potential-issue tests added later test new behaviour, so they were not run against `main`.)

### Shared infrastructure the fixes rely on

| File | Purpose |
|---|---|
| `src/server/app.ts` | The Hono app, extracted from the route file so tests can call it. Adds the **global error handler** |
| `src/lib/server/errors.ts` | `ApiError` plus a mapping from Appwrite 400/401/404/409 to proper statuses. Anything else becomes a generic 500 with no internals |
| `src/lib/server/access.ts` | `requireMember` (403), `requireAdmin` (403), `requireProjectInWorkspace` / `requireMemberInWorkspace` (400) |
| `src/lib/server/documents.ts` | `getDocumentOrNull`, paginated `listAllDocuments`, batched `getDocumentsByIds`, retry-safe `deleteAllDocuments`, and `getUserSummaries`, which tolerates deleted users |
| `src/lib/server/cascade.ts` | Ordered, retryable cascades for stories, projects and workspaces |
| `src/lib/server/uploads.ts` | Image validation (type, magic bytes, size; no SVG) |
| `src/lib/dates.ts` | Date-only semantics for due dates and timezone-aware "today" |
| `src/lib/analytics.ts` | Pure dashboard analytics |
| `src/lib/limits.ts` | Field limits shared by forms and API |
| `src/lib/api-error.ts`, `src/lib/query-invalidation.ts` | Server error messages in the UI, and one place for cache invalidation |
| `src/middleware.ts` | Server-side redirect for signed-out page requests |

**Status codes used everywhere:** 401 means no valid session. 403 means signed in but not a member or not an admin. 404 means the document does not exist. 400 means a malformed request or a cross-workspace reference. 409 means a conflict (a stale update, or a reused request ID).

---

## 2. Confirmed defects

Every entry gives the original issue, the root cause found in the code (checked independently, not copied from the report), the files changed, the fix, the regression test, and the verification result.

### Phase A: data integrity and security

#### BUG-01: Tasks accept a project or assignee from another workspace (P1)
- **Root cause:** `POST /api/tasks` and `PATCH /api/tasks/:id` checked that the caller belonged to the supplied `workspaceId`, but never checked that `projectId` and `assigneeId` belonged to that workspace, or existed at all. The PATCH schema also accepted `workspaceId`. **Found while investigating:** the comments `GET` and `POST` handlers called `getMember()` and ignored the result, so any signed-in user could read and post comments on any story in any workspace.
- **Files:** `src/features/tasks/server/route.ts`, `src/features/comments/server/route.ts`, `src/lib/server/access.ts`, `src/features/tasks/schemas.ts`
- **Fix:** On create and update, the project and the assignee must exist and belong to the story's workspace (400 otherwise; existence elsewhere is not disclosed). A PATCH cannot change `workspaceId`. A non-member gets 403. All four comment handlers require membership, and `workspaceId`, `projectId` and author always come from the server. Populated lists drop any project or assignee from another workspace.
- **Regression tests:** `tests/api/phase-a-data-integrity.test.ts`: "BUG-01: cross-workspace references on tasks" (7 tests) and "Comments access control".
- **Verification:** Fails on `main` (`expected 200 to be 400`). Passes on the branch.

#### BUG-02: Workspace delete leaves all its data behind (P1)
- **Root cause:** `DELETE /api/workspaces/:id` deleted only the workspace document (`// TODO: Delete members, projects, and tasks`), then wrote an activity entry for the deleted workspace, which was orphaned immediately.
- **Files:** `src/features/workspaces/server/route.ts`, `src/lib/server/cascade.ts`, `src/lib/server/documents.ts`
- **Fix:** A safe deletion strategy (node-appwrite 14 has no multi-document transactions). The order is: other members first (stops their writes), then comments, notifications, stories, projects, activity entries and icons, then the workspace document, and the admin's own membership last. Every pass re-lists until empty, so documents written concurrently are caught, and follows pagination past the 25-document default. If a run fails midway, the admin is still a member and can retry, and the retry finishes the cleanup even when the workspace document is already gone. Admin only (403 otherwise).
- **Regression tests:** "BUG-02: workspace deletion cascades": a full cascade with 30+ stories, data of another workspace untouched, deleted data no longer reachable (403/404), a MEMBER refused with 403, and a retry after a failure injected midway.
- **Verification:** Fails on `main` (projects left: 1). Passes on the branch.

#### BUG-03: Project delete leaves stories that crash My Stories (P1)
- **Root cause:** `DELETE /api/projects/:id` deleted only the project (`// TODO: Delete tasks`). The orphaned stories then made `GET /api/tasks/:id` throw on `getDocument(project)` (500), and the list rendered `task.project.name` on `undefined`, which crashed My Stories. TypeScript missed it because `Task` extends `Models.Document`, whose index signature is `any`.
- **Files:** `src/features/projects/server/route.ts`, `src/lib/server/cascade.ts`, `src/features/tasks/server/route.ts`, `src/features/tasks/types.ts` (new `PopulatedTask`), `columns.tsx`, `kanban-card.tsx`, `task-overview.tsx`, `task-breadcrumbs.tsx`, `event-card.tsx`, `scripts/cleanup-orphans.ts`, `scripts/orphans.ts`
- **Fix:** Deleting a project deletes its comments, notifications and stories, then the project, then sweeps again for stories created meanwhile. Readers tolerate legacy orphans: `project` and `assignee` come back as `null`, and the UI shows "No project" or "Unassigned". `npm run cleanup:orphans` (dry run by default, `--delete` to apply) removes orphans already in the database.
- **Regression tests:** "BUG-03: project deletion removes its stories" (2 tests), and `tests/api/orphan-cleanup.test.ts`.
- **Verification:** Fails on `main`. Passes on the branch.

#### BUG-04: `GET /api/tasks` returns 500 for an empty workspace or project (P1)
- **Root cause (differs from the report's guess):** With no stories, the handler called `listDocuments(MEMBERS_ID, [])` with **no filter**, which returns members of *every* workspace. It then called `users.get()` for each of them. Any member whose Appwrite user had been deleted (the QA run left such a record) threw a 404, and the request failed. The same code path could fail on populated workspaces too.
- **Files:** `src/features/tasks/server/route.ts`, `src/lib/server/documents.ts`
- **Fix:** Lookups are skipped when there are no IDs, fetched by `Query.equal("$id", ids)` in batches of 100 (Appwrite's limit), and a deleted user shows as "Unknown user". Lists follow pagination.
- **Regression tests:** "BUG-04: empty workspaces and projects return valid empty states" (3 tests).
- **Verification:** Fails on `main`. Passes on the branch.

#### BUG-16: Uploads are not validated; an SVG with a script is stored and served publicly (P2)
- **Root cause:** Workspace and project create/update passed any `File` straight to `storage.createFile`, and stored any string as `imageUrl` (including `javascript:` or an external URL).
- **Files:** `src/lib/server/uploads.ts`, `src/lib/limits.ts`, `src/lib/image-upload.ts`, the workspace and project routes and schemas, the four icon forms
- **Fix:** Server-side: PNG, JPEG, GIF and WebP only. The declared type must match the file's **magic bytes**. Maximum 1 MB. **SVG is rejected** (sanitising it safely would need a full XML sanitiser, which is out of proportion for an avatar). The file is re-typed and renamed before storage, and a string image must point into our own bucket. The forms check type and size first and say "PNG, JPEG, GIF or WebP, max 1 MB".
- **Regression tests:** `tests/api/phase-a-uploads.test.ts`, "BUG-16" (7 tests): SVG with a script, text file, text renamed to .png, 2 MB PNG, `javascript:` and external URLs, project create/update, workspace create, and a valid PNG accepted.
- **Verification:** Fails on `main`. Passes on the branch. **Note:** the files uploaded during the QA run are still in the bucket (see Unresolved).

### Phase B: AI assistant

#### BUG-05: Create Story stays enabled, so a second click duplicates the story (P1)
- **Root cause:** `TaskGenerationPreview` received `onConfirm={() => {}}`, so it never left its form state after success. The button re-enabled once `isPending` cleared. The card is also re-mounted whenever the panel closes, so component state alone could not remember the creation. The API had no idempotency.
- **Files:** `task-generation-preview.tsx`, `story-plan-preview.tsx`, `src/features/ai/lib/proposal-store.ts`, `ai-assistant.tsx`, `src/features/tasks/server/route.ts`, `src/features/tasks/schemas.ts`
- **Fix:** Each proposal (keyed by the AI tool-call ID) gets an idempotency key that is stored for the tab's lifetime and sent as `requestId`. The server uses it as the **document ID**, so a replay returns the first story, and a race between two clicks ends in Appwrite's 409, which the server answers with the winner's story. A `requestId` used in another workspace returns 409. After success the card shows "Story … created · View story" permanently. The story-plan card does the same per item and resumes after a partial failure without duplicating.
- **Regression tests:** `tests/api/phase-b-ai.test.ts`, "BUG-05" (replay, 3-way race, foreign key reuse). `tests/e2e/ai-assistant.spec.ts`, "BUG-05/06" (double-click, close and reopen the panel, exactly one stored story).
- **Verification:** The probe on `main` stores 2 stories. The branch stores 1, in API and E2E tests.

#### BUG-06: The proposal ignores due date, status and assignee; due date set to "now" (P1)
- **Root cause:** The card hard-coded `status: TaskStatus.BACKLOG` and `dueDate: new Date()`, and its `TaskProposal` type had no date, status or assignee fields. The model also had no way to resolve people: `getMembers` returned IDs without names, so "assigned to me" could not be resolved.
- **Files:** `task-generation-preview.tsx`, `src/features/ai/server/tools.ts`, `src/features/ai/server/route.ts`, `create-task-form.tsx`
- **Fix:** The card shows and saves the proposed **project, weight, status, due date and assignee**, with status, date and assignee editable. `getMembers` returns names and `isCurrentUser`. Tool descriptions require every field the user asked for, with dates as `YYYY-MM-DD`. The form's AI auto-fill keeps the day stable across timezones.
- **Regression tests:** `phase-b-ai.test.ts`, "BUG-06" (the proposal carries exactly the requested fields; the saved record has the requested day, status, weight and assignee). The E2E test checks the card's fields and the stored record.
- **Verification:** Passes, checked against the actual database record.

#### BUG-14: Slow replies, empty bubble plus a second indicator, no timeout or cancel (P2)
- **Root cause:** No timeout on `streamText`. Tool states were checked with the old AI SDK v4 names (`partial-call`/`call`), which the installed v7 never emits, so tool-only messages rendered as **empty bubbles** next to the typing indicator. Errors offered only "Refresh page". Timeouts arrive as an `abort` chunk, which the client treats as a normal empty finish.
- **Files:** `src/features/ai/server/route.ts`, `ai-assistant.tsx`
- **Fix:** Validation and membership checks happen **before** the model call. History is capped at 20 messages. `maxRetries: 1`. Timeouts are 90 s total, 45 s per step and 30 s to first chunk (configurable), and the stream stops when the client disconnects. A timeout reaches the client as an explicit `AI_TIMEOUT` error. The UI shows one progress indicator, labels each tool call ("Looking up projects…"), hides empty bubbles, and offers **Stop**, a "taking longer than usual" notice after 20 s, and **Try again**.
- **Regression tests:** "POT-08 / BUG-14" in `phase-b-ai.test.ts` (timeout ends the stream with `AI_TIMEOUT` in under 10 s). `ai-assistant.spec.ts`, "BUG-14" (single indicator, Stop, timeout message, Try again, no empty bubbles).
- **Verification:** Passes. **Limit:** real model latency (40–117 s in the QA run) depends on the provider and model, and could not be measured without credentials. These changes bound and explain the wait, but they cannot make the model faster.

#### BUG-15: The AI reports due dates one day early for IST users (P2)
- **Root cause:** The picker stored the *local* midnight as an instant (Dec 17 in IST became `2026-12-16T18:30Z`). Tools returned that instant, the model formatted it in UTC, and the system prompt did not include today's date or the user's timezone.
- **Files:** `src/lib/dates.ts` (new), `tools.ts`, `project-health.ts`, `route.ts` (AI), `src/lib/rpc.ts`, `src/lib/server/timezone.ts`
- **Fix:** See POT-02. Tool results return `YYYY-MM-DD`. The browser sends `x-timezone` with every request, and the system prompt states "Today's date: … (timezone …)". Overdue and upcoming are computed in the user's timezone.
- **Regression tests:** "BUG-15" in `phase-b-ai.test.ts` (a legacy IST value is reported as Dec 17; the prompt contains the date and timezone; due today counts as upcoming), `tests/unit/dates.test.ts`, and the E2E "BUG-15" test.
- **Verification:** The probe on `main` returns `2026-12-16T18:30:00.000+00:00`. The branch returns `2026-12-17`.

#### BUG-31: The placeholder wraps; the proposal card overflows the panel (P3)
- **Root cause:** Cards were rendered inside the 85%-wide message bubble at a fixed `sm:w-[320px]`, and the placeholder text was too long for one line.
- **Files:** `ai-assistant.tsx`, `task-generation-preview.tsx`
- **Fix:** Cards render outside the bubble at full panel width (`min-w-0`), the panel scroller hides horizontal overflow, and the placeholder is "Ask about your workspace…". The Create button stays visible, with a hint when something is missing.
- **Regression test:** `ai-assistant.spec.ts`, "BUG-31" (at 1079 px: placeholder on one line, button inside the panel, no horizontal overflow).
- **Verification:** Passes.

### Phase C: analytics and business logic

#### BUG-07: Dashboard "Total" cards count only this month's stories (P1)
- **Root cause:** Every analytics count filtered on `$createdAt` within the current calendar month (ten queries), and each query was also capped at the default 25 documents.
- **Files:** `src/lib/analytics.ts` (new), workspace and project analytics routes, `src/components/analytics-card.tsx`
- **Fix:** The values are **all-time counts**, matching the labels. The small trend number keeps its original meaning (created this month minus last month, in the viewer's timezone), now with a tooltip, and a zero trend is shown neutral. Overdue uses calendar days.
- **Regression tests:** `tests/api/phase-c-analytics.test.ts`, "BUG-07" (unit and API with 31 old stories). `analytics.spec.ts`, "BUG-07".
- **Verification:** The probe on `main` returns 1 instead of 4. The branch returns all stories.

#### BUG-09: An empty project shows 100% complete and Healthy (P2)
- **Root cause:** `completionRate = totalTasks > 0 ? … : 100` in `project-health.ts`. An empty task list also produced "Nothing pending — all tasks … complete".
- **Files:** `project-health.ts`, `project-health.tsx`, the AI system prompt
- **Fix:** `isEmpty: true`, `completionRate: 0`, status `NO_STORIES`. The card shows "No stories yet…", and the assistant is told to say so.
- **Regression tests:** "BUG-09" in `phase-c-analytics.test.ts` and `analytics.spec.ts`.
- **Verification:** The probe on `main` returns 100. The branch returns 0 with an empty state.

#### BUG-10: Backlog card counts To Do; In Progress excludes In Review (P2)
- **Root cause:** `backlogTasks` counted `BACKLOG + TODO`, and `activeTasks` counted `IN_PROGRESS + IN_REVIEW`. Neither matches a Kanban column.
- **Files:** `project-health.ts`, `project-health.tsx`
- **Fix:** `backlogTasks` counts the Backlog column only. The cards map one-to-one to the board: **Backlog, To do, In progress, In review** (from `statusDistribution`). The high-priority-backlog risk still considers everything not started.
- **Regression tests:** "BUG-10" in `phase-c-analytics.test.ts` and `analytics.spec.ts`.
- **Verification:** The probe on `main` returns 1 for a To Do story. The branch returns 0.

#### BUG-11: A 34.5 workload is rounded to 35 and flagged against the 35 threshold (P2)
- **Root cause:** `computeWorkloadScore` ran `Math.round()` *before* classifying, and the risk text always said "significantly above the team average", even for a single member, where the average is their own score.
- **Files:** `tools.ts`, `project-health.ts`, `docs/WORKLOAD_SCORING.md`
- **Fix:** **The formula is unchanged** (see POT-01). The level is decided on the exact score, and the shown score has one decimal. The risk text names the threshold, and mentions the team average only when there is more than one member and the member is above it.
- **Regression tests:** "BUG-11" in `phase-c-analytics.test.ts` (the QA example gives exactly 34.5 and Medium; exactly 35 gives High; the health API shows no overloaded risk at 34.5 and no "team average" for a lone member).
- **Verification:** The probe on `main` returns High. The branch returns Medium.

#### BUG-18: Analytics and health do not refresh after a story is created (P2)
- **Root cause:** Story mutations invalidated only `["tasks"]` and `["task", id]`, never `workspace-analytics`, `project-analytics` or `project-health`.
- **Files:** `src/lib/query-invalidation.ts` (new), the task create/update/delete/bulk hooks, project delete, member delete
- **Fix:** One helper invalidates everything derived from stories (lists, story, workspace and project analytics, health, activity).
- **Regression test:** `analytics.spec.ts`, "BUG-18" (create through the dialog, and the Total card goes from 0 to 1 without a reload).
- **Verification:** Passes.

#### BUG-26: The workload chart has no axis and never shows the threshold line (P3)
- **Root cause:** `<XAxis hide />`, and the auto domain ended at the highest score, so `ReferenceLine x={35}` fell outside it.
- **Files:** `project-health.tsx`
- **Fix:** A visible, labelled score axis whose domain always extends past 35, plus `ifOverflow="extendDomain"` and a label on the dashed line.
- **Regression test:** `analytics.spec.ts`, "BUG-10 / BUG-26" (with a score of about 13, the reference line and axis ticks still render).
- **Verification:** Passes.

### Phase D: API reliability

#### BUG-08: Missing or invalid IDs return 500 across the API (P2)
- **Root cause:** Handlers called `databases.getDocument()` without handling Appwrite's 404, there was no global error handler, and expired sessions, wrong passwords and bad OAuth tokens all threw. A PATCH with an empty payload made Appwrite return 400, which surfaced as 500.
- **Files:** `src/server/app.ts`, `src/lib/server/errors.ts`, `src/lib/session-middleware.ts`, every route, `src/features/auth/server/route.ts`, `src/app/oauth/route.ts`, `src/features/notifications/server/service.ts`
- **Fix:** A global `onError` maps Appwrite errors to proper statuses. Handlers use `getDocumentOrNull` and return 404 with a message, and empty or cross-workspace PATCHes return 400. Expired sessions return 401 and clear the cookie. A wrong password returns 401 ("Invalid email or password"), a duplicate sign-up 409, rate limiting 429. A bad `/oauth` callback redirects to `/sign-in?error=oauth` with a readable message. **Also fixed:** a failed notification no longer fails the story or comment that was already saved, which would have invited a duplicate retry.
- **Regression tests:** `tests/api/phase-d-status-codes.test.ts`, "BUG-08" (all 15 endpoints from the report return 404; 400 cases; 401/409 auth; an Appwrite outage gives a generic 500 with no internals). `api-reliability.spec.ts`, "BUG-08" (OAuth).
- **Verification:** Fails on `main`. Passes on the branch.

#### BUG-21: Members see admin controls, and the server answers 401 instead of 403 (P3)
- **Root cause:** Role and membership failures returned `401 Unauthorized`, and the UI had no way to know the viewer's role.
- **Files:** `src/lib/server/access.ts`, every route, `src/features/members/server/route.ts` (new `GET /api/members/me`), `use-current-member.ts`, `edit-workspace-form.tsx`, the settings client, `members-list.tsx`, `src/lib/api-error.ts`, 22 mutation hooks
- **Fix:** 403 with an explanation ("Only workspace admins can delete the workspace"). Hooks show the server's message. Members see settings **read-only**, without Reset invite link or Delete Workspace, and their only member action is "Leave workspace". **New invariant:** a workspace can no longer lose its last admin, by removal or downgrade (see Unresolved: confirm).
- **Regression tests:** "BUG-21" in `phase-d-status-codes.test.ts` (5 admin-only actions return 403 for a MEMBER; 14 endpoints return 403 for a non-member; role endpoint; last-admin rule). `api-reliability.spec.ts`, "BUG-21" (member and admin views).
- **Verification:** Fails on `main` (401). Passes on the branch.

#### BUG-33: Validation runs before auth; protected pages return 200 (P3)
- **Root cause:** `POST /api/workspaces` listed `zValidator` before `sessionMiddleware`. Pages redirected only after rendering (`redirect()` in the page or on the client).
- **Files:** `src/features/workspaces/server/route.ts`, `src/middleware.ts` (new), `src/app/(auth)/sign-in/page.tsx`
- **Fix:** Every route authenticates first. The middleware returns a **307** to `/sign-in?next=…` when no session cookie is present (cookie presence only; validity is still checked by pages and API). Sign-in returns to a same-site `next` path, and `//host` is rejected to prevent an open redirect.
- **Regression tests:** "BUG-33" in `phase-d-status-codes.test.ts` and `api-reliability.spec.ts`. Sign-in end to end with `?next` is in `frontend.spec.ts`.
- **Verification:** Fails on `main` (400 with schema). Passes on the branch.

### Phase E: frontend and user experience

| ID | Root cause | Fix (files) | Regression test | Result |
|---|---|---|---|---|
| **BUG-12** Calendar hides stories | `showAllEvents` inside fixed-height rows silently clipped extra events; titles were not truncated | `popup` with "+N more" opens a list of every story that day; titles truncated with a tooltip; events use calendar days (`data-calendar.tsx`, `.css`, `event-card.tsx`) | `frontend.spec.ts` "BUG-12" (9 stories on one day, "+N more", popup lists all) | Pass |
| **BUG-13** No max lengths; 3,000-character name widens tables | No `.max()` in schemas; `line-clamp` does not break unbroken strings | Shared limits (story 200, project/workspace 64, user 128, password 8–256, description 5,000) in API and forms; truncation and tooltips in table, kanban, breadcrumbs, project header | `phase-a-uploads.test.ts` "BUG-13" (4 tests); `frontend.spec.ts` "BUG-13" (375 and 1280 px) | Pass |
| **BUG-17** Notifications aren't links | Page navigated only for `entityType` task/project; comment notifications have entity `comment` | `notificationHref()` (uses `taskId`); items are real links (`notifications/utils.ts`, notifications page) | `frontend.spec.ts` "BUG-17" | Pass |
| **BUG-19** /privacy and /terms 404 | Pages did not exist | Public pages describing actual data handling, flagged for legal review (`src/app/(legal)/…`); middleware allows them | `frontend.spec.ts` "BUG-19" | Pass |
| **BUG-20** No security headers | None configured; `X-Powered-By` on | CSP (`frame-ancestors 'none'`, Appwrite origin only), XFO DENY, HSTS, nosniff, Referrer-Policy, Permissions-Policy, `poweredByHeader: false` (`next.config.mjs`) | `frontend.spec.ts` "BUG-20" | Pass |
| **BUG-22** Wrong page titles | Navbar mapped only `tasks` and `projects`; everything else fell back to Home | Per-route headings (Story details, Notifications, Activity, project name) and tab titles; one h1 per page (`navbar.tsx`, activity client) | `frontend.spec.ts` "BUG-22 / BUG-23" (6 routes) | Pass |
| **BUG-23** Both story cards titled "Overview" | Hard-coded in `task-description.tsx` | "Description" | same test | Pass |
| **BUG-24** Two close buttons; project not preselected | The form added its own × on top of the dialog's; the wrapper never read the route's project | Removed the form's ×; `defaultProjectId` from the route (`create-task-form*.tsx`) | `analytics.spec.ts` "BUG-24" | Pass |
| **BUG-25** Wrong messages for empty fields | `z.coerce.date()` / `.email()` / `.min(8)` messages fired for empty input | "Required" first on sign-in, sign-up and story forms (`auth/schemas.ts`, `tasks/schemas.ts`) | `frontend.spec.ts` "BUG-25" | Pass |
| **BUG-27** "almost 2 years"; no ago/in; no overdue colour | `formatDistanceToNow` on an instant | `relativeDue()` in calendar days: "Due in 4 days", "Overdue · 2 years ago" in red; `TaskDate` shows the right day and "(Overdue)" | `dates.test.ts`; `frontend.spec.ts` "BUG-27" | Pass |
| **BUG-28** Kanban scroll jumps after a drop | **Measured (differs from the report):** board position and health card were unchanged; moving a card shortened the tallest column, the page got 130 px shorter, and the browser clamped the scroll position | The board keeps its pre-drag height (measured before the card lifts) until the set of stories changes (`data-kanban.tsx`) | `frontend.spec.ts` "BUG-28" (scroll and board position identical after drop and refetch) | Pass (was 130 px before the fix) |
| **BUG-29** No optimistic comment | Waited for a refetch | Optimistic insert with rollback and "Posting…" state; actions labelled and keyboard-reachable (`use-create-comment.ts`, `comments-section.tsx`) | `frontend.spec.ts` "BUG-29" (save delayed 3 s; comment visible within 1 s) | Pass |
| **BUG-30** View resets; no "today"; unnamed buttons | View kept only in `?task-view` (lost when navigating without it); `.rbc-today` styled transparent; icon-only buttons | View remembered in `localStorage`; today highlighted; names on prev/next and delete buttons (`task-view-switcher.tsx`, calendar, breadcrumbs) | `frontend.spec.ts` "BUG-30" (2 tests) | Pass |
| **BUG-32** "Login with" on Sign Up; logo shift; no autocomplete | Copy reused from sign-in; lazily loaded logo with no reserved box | "Sign up with Google/GitHub"; `autocomplete` on every auth field; logo `priority` in a fixed 152×56 box | `frontend.spec.ts` "BUG-32" | Pass |

---

## 3. Potential issues: decisions and changes

| ID | Decision / intended behaviour | Change made | Test |
|---|---|---|---|
| **POT-01** Workload formula | **Additive** bonuses per story (Σweight + 4×overdue + 2×upcoming + 0.5×active), as the code always did. Documented in `docs/WORKLOAD_SCORING.md`. The multiplicative reading would need new thresholds and a product decision | Documentation only; formula unchanged | `phase-c-analytics.test.ts` BUG-11 |
| **POT-02** Due-date storage | Due dates are **calendar days**, stored as UTC midnight of the day, so every viewer sees the same day. Legacy local-midnight values are read correctly (rounded to the nearest UTC midnight, exact for UTC−11:59 to +11:59). `npx tsx scripts/normalize-due-dates.ts` rewrites them in the database (dry run by default, `--apply` to write) | `src/lib/dates.ts` used by forms, API, analytics, health, AI, calendar | `dates.test.ts`, `orphan-cleanup.test.ts` |
| **POT-03** "Due in N days" | Counted in **calendar days** in the viewer's timezone, never in hours | `relativeDue`, `TaskDate`, health engine | `dates.test.ts` ("in 2 days" at 23:00) |
| **POT-04** Concurrent updates | (a) Edits from one tab and Kanban moves are **saved in order** (React Query mutation scopes). (b) The edit dialog sends `expectedUpdatedAt`, and the API returns **409** if the story changed meanwhile. Appwrite has no compare-and-set, so (b) narrows the window but cannot close it | Hooks, PATCH route | `tests/api/potential-issues.test.ts` POT-04 (stale save gives 409 and the newer value is kept; a current save gives 200). (a) has no automated test |
| **POT-05** My Stories scope | Ambiguous, **not changed**: the page still lists all workspace stories (with an assignee filter) | None | — needs a decision |
| **POT-06** Search | Word-prefix matching is Appwrite's full-text behaviour; substring search would be a product change | None | — needs a decision |
| **POT-07** Invite code visible to members | **Not changed.** Members can still read it, so they can share the link; only admins can reset it | Reset hidden from members (BUG-21) | — confirm |
| **POT-08** AI cost and abuse | Membership checked **before** the model call (403), empty prompt returns 400, reasoning text not streamed. Gemini's `thoughtSignature` is kept: it is an opaque token Gemini needs on later tool-call turns, and removing it would break follow-up questions | AI route | `phase-b-ai.test.ts` POT-08 |
| **POT-09** Orphaned comments | Deleting a story deletes its comments and notifications. A comment left by an already-deleted story can be edited or deleted (no more 500). The orphan script removes old ones | Cascade, comments route | Phase A tests, `orphan-cleanup.test.ts` |
| **POT-10** Weight 4 not in picker | Existing weights are preserved: the API accepts 1–13, and edits that do not touch the weight do not change it. The picker still offers 1, 2, 3, 5, 8, 13 (whether to offer 4 is a product choice) | None needed for data safety | `potential-issues.test.ts` POT-10 (weight 4 survives a rename) |
| **POT-11** Members can delete stories | **Not changed:** any member can still delete a story. The rule is in one place (the story DELETE handler) so it is a one-line change once decided | None | — needs a decision |
| **POT-12** Self-mention | **Intended:** no notification for mentioning yourself (kept, documented in code). **Behaviour change:** before, a mention notified someone only if the whole rest of the sentence equalled their name, so "@Carol Smith please review" notified nobody. A mention now matches when it starts with a member's full name | Mention matching in the comments route | `potential-issues.test.ts` (other member notified; self not; non-member not) |

---

## 4. Unresolved issues and limits

These are open, or are verified only under the limits stated.

1. **No test against real Appwrite.** All API and E2E tests use the in-memory emulator, and the real collections' attribute sizes, indexes and permissions were not exercised. **Action:** run the E2E suite or a manual smoke test against a staging Appwrite project before release. Things to check: full-text indexes on `name` and `content`, the `weight` attribute, string sizes versus the new limits, and bucket settings.
2. **AI verified with a scripted model only.** Real latency and output quality (OpenAI or Gemini) were not measured. Timeouts, cancel, idempotency and field handling are verified; model speed is not.
3. **No atomic transactions.** Cascades are ordered, retryable and re-checked, but not atomic: a crash midway leaves partial deletion that a retry finishes.
4. **POT-04 is narrowed, not closed.** No compare-and-set is possible in node-appwrite 14, and Kanban moves have no cross-user stale check (last write wins between users).
5. **Existing production data needs one-off scripts.** Run `npm run cleanup:orphans` (dry run, then `--delete`) and `npx tsx scripts/normalize-due-dates.ts` (dry run, then `--apply`) with the production env.
6. **Files uploaded during the QA run** (SVG with a script, 2 MB PNG, text file) are still in the Appwrite bucket and are publicly readable. Delete them in the Appwrite console. Also restrict the bucket to `png, jpg, jpeg, gif, webp` and 1 MB there, as defence in depth.
7. **Product decisions still needed:** POT-05 (My Stories scope), POT-06 (search), POT-07 (invite code for members), POT-11 (who may delete stories), and confirmation of the **new last-admin invariant** (BUG-21).
8. **Dependencies are out of date and out of scope.** `next@14.2.14` and other packages have published advisories (see the earlier technical audit). Upgrading them was not part of this QA scope and should be done separately with its own testing.
9. **CSP allows `'unsafe-inline'` scripts.** Next.js 14 needs it without a nonce-based setup. A nonce CSP would be stronger.
10. **The legal pages are a factual description, not legal advice.** The operator should review them.
11. **Not covered:** mobile drag-and-drop, real devices, very large workspaces (lists now paginate, capped at 20,000 documents per query), and email/OAuth flows against real providers.
12. `src/features/projects/components/project-health-dashboard.tsx` is unused (dead code) and was left unchanged.

---

## 5. Running the checks

```bash
npm ci
npm run typecheck && npm run lint
npm test                 # unit + API (Vitest, in-memory Appwrite emulator)
npm run test:e2e         # builds .next-e2e, then Playwright (Chromium)
npm run build            # production build
```

`npm run test:e2e` needs Chromium: run `npx playwright install chromium` once. The E2E build sets `AI_PROVIDER=mock` and `ALLOW_MOCK_AI=1`. The scripted model can only be enabled with **both** variables, so it can never be selected in production by accident.

---

## Original QA findings (for reference)

The original audit (live site, black-box, 2026-12-15) is the shared Claude Doc "Jira Masala QA test report". Its IDs (BUG-01…33, POT-01…12) are used unchanged in this document and in the test names.
