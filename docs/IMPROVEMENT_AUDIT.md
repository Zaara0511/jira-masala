# Jira Masala — Improvement Audit (baseline)

Branch: `improve/intelligence-and-quality`, created from `fix/qa-audit-and-reliability` at `4626d07`
(QA Phase 2 work: 33 defects fixed and verified, see `docs/QA_AUDIT_REPORT.md`).
Date: 2026-12-16.

This audit records the state **before** this round of work. Each item is labelled:

- **Confirmed**: verified by reading code, running a tool, or a failing test.
- **Suspected**: plausible, but not yet reproduced. Not treated as a defect.

---

## 1. Architecture

| Layer | Implementation |
|---|---|
| UI | Next.js 14.2.14 App Router, React 18, Tailwind 3, shadcn/ui (Radix), lucide and react-icons |
| Client data | TanStack Query 5 through a typed Hono RPC client (`src/lib/rpc.ts`); URL state with nuqs 1 |
| API | One Hono app mounted at `/api/[[...route]]` (`src/server/app.ts`), with one router per feature under `src/features/*/server/route.ts` and a global `onError` (`handleApiError`) |
| Auth | Appwrite email/password and OAuth sessions, stored in a cookie. `sessionMiddleware` builds a session-scoped Appwrite client, so every database call runs as the user |
| Authorisation | Server-side membership and role checks (`src/lib/server/access.ts`). Workspace IDs are read from stored documents, never trusted from the client |
| Data | Appwrite database with collections workspaces, members, projects, tasks, activities, notifications, comments, plus an images bucket |
| AI | Vercel AI SDK v7 `streamText` with tools (`src/features/ai/server/tools.ts`), using Gemini or OpenAI. Deterministic analytics engines (workload, project health) back the tools. Proposals are rendered as review cards and nothing is written without a click |
| Tests | Vitest unit and API tests against an in-memory Appwrite emulator; Playwright E2E against a production build that talks to the emulator over HTTP |

### Data available for analysis (this decides which product features are honest)

| Data | Present? | Notes |
|---|---|---|
| Task status, weight (1–13), due date (date-only), assignee, project | Yes | |
| Status-change history | **Yes** | Every task PATCH logs an activity whose `metadata` holds `{previousStatus, newStatus}`, with `entityId` set to the task id |
| Due-date and assignee history | Partial | The activity says "Assignee changed" but stores neither the old nor the new value. Old due dates are not stored |
| Task dependencies | **No** | AI story plans show a `dependsOn` line in the preview, but it is never saved |
| Sprints, milestones, planned dates | **No** | |
| Comments with author, time and task | Yes | |
| Decisions | **No** collection | |

## 2. Working features (verified by the existing 83 Vitest and 32 Playwright tests)

- Auth (sign-in, sign-up, OAuth, logout)
- Workspaces: create, edit, delete, invite, join, members, roles
- Projects
- Stories: create, edit, delete, bulk move, Kanban, table and calendar views
- Comments with mentions
- Notifications
- Activity log
- Global search
- Workspace and project analytics
- Project health engine and workload scoring
- AI assistant: chat, story proposal, story plan with assignment, task update proposal

## 3. Confirmed defects and gaps found in this audit

### Security and dependencies (confirmed with `npm audit --omit=dev`)

- **S1, Confirmed.** `next@14.2.14` has 26 or more advisories, including a middleware authorisation bypass, SSRF through WebSocket upgrades, RSC denial of service, and XSS with CSP nonces. The newest 14.x release (14.2.35) is still affected. In isolated lockfiles, `next@15.5.31` has **no** direct advisories, and 16.5.2 is fully clean.
- **S2, Confirmed.** `hono@4.6`: RegExpRouter can skip wildcard middleware, and `mount()` paths can bypass middleware.
- **S3, Confirmed.** `zod@3`: memory exhaustion on oversized constrained collections (fixed in 4.6.6). `@hono/zod-validator@0.3` depends on it.
- **S4, Confirmed.** Transitive: `undici` < 7.30.1, `cross-spawn` < 7.1.1, `source-map-js` < 1.2.2.
- **S5, Confirmed, carried over from the staging plan F2.** Collection-level Appwrite permissions may allow direct client access that bypasses the API. This needs a check on the real Appwrite instance and cannot be fixed from code here. It is documented in `docs/STAGING_VERIFICATION_PLAN.md` §3.

### Functional

- **F1, Confirmed. Corrected during the work: worse than first recorded.** Project settings show *Delete project* to non-admins, and the API **does not** reject them. Any member could delete a project, and the cascade removed all of its stories, comments and notifications. (The first draft of this audit said the API returned 403; reading the route showed otherwise.)
- **F12, Confirmed.** Kanban moves (`POST /api/tasks/bulk-update`) logged one summary activity with no story id and no statuses. Status history and the activity filter "Status Changed" were empty for most moves.
- **F13, Confirmed.** The AI tool `proposeTaskUpdate` existed, but its proposals were never rendered, so AI-suggested edits silently disappeared.
- **F2, Confirmed.** Comment edit and delete controls appear on every comment, whoever wrote it. The server enforces authorship, so the UI offers actions that always fail.
- **F3, Confirmed.** Dashboard analytics colour "Overdue" and "Incomplete" increases green (`variant="up"`). The value class is `className="3xl"`, which is not a Tailwind class, so the main number renders at the default size.
- **F4, Confirmed.** The notifications page and dropdown treat a fetch error as "no notifications". The task view treats an error as "No results". The members list renders blank while loading or on error.
- **F5, Confirmed.** The join page says "Project not found" for an invalid workspace invite.
- **F6, Confirmed.** Activity search filters only the 20 rows on screen, and its empty state ignores active filters.
- **F7, Confirmed.** The story description drops line breaks, and Cancel does not reset the draft.
- **F8, Confirmed.** `PageLoader` uses `h-screen` inside the dashboard shell, which adds an extra screen of scroll.
- **F9, Confirmed.** `src/app/error.tsx` nests a `Link` inside a `Button` without `asChild` and never offers `reset()`.
- **F10, Confirmed.** The update-comment, delete-comment and mark-notification(s)-read mutations fail silently, with no error toast.
- **F11, Confirmed.** The edit-story modal renders empty when the story cannot be loaded.

### UI/UX and accessibility (full list from a code-level review, verified)

- No dialog has an accessible title: `DialogTitle` and `DrawerTitle` appear 0 times outside the primitives.
- About 10 icon-only buttons have no accessible name. Several controls are clickable `<div>`s or SVGs: the add-workspace and add-project icons, the Kanban card menu trigger, the search trigger and results, notification items and calendar events.
- Dark mode is wired (tokens and 45 `dark:` classes) but has no `ThemeProvider`, so it is unreachable. There are 19 hard-coded `bg-white` uses.
- Card and heading styles are inconsistent, and the icon sets are mixed (react-icons and lucide).
- Due-date colours rely on low-contrast yellow and orange text, and signal status by colour alone.
- Sign-in and sign-up inputs have no labels.
- On mobile, the page title is hidden below `lg`, and the AI button covers pagination.
- The AI panel has no Escape key handling and no focus management.

### Product gaps

- **P1.** There is no way to see where work is piling up, such as the review queue, long-stalled work or unassigned urgent work. Project health reports scores, not flow.
- **P2.** Changes that matter (reassigning, moving a due date, raising weight) give no preview of their effect on people's workload or on deadlines.
- **P3.** There is no handover view. When someone changes role or leaves, nothing gathers their open work, blockers and unanswered questions.
- **P4.** The AI assistant cannot answer "what's blocking us?" or "summarise what X is working on for a handover" from real data.

## 4. Evaluation of the five proposed product opportunities

| Opportunity | Data support | Decision |
|---|---|---|
| **A. Bottleneck Detective** | Strong: statuses, due dates, weights, assignees, and status-change timestamps from the activity log | **Build.** It uses only real relationships. Dependency-based claims are left out because dependencies are not stored |
| **E. Knowledge Recovery (handover)** | Strong: open tasks, overdue items, comments (with unanswered questions detectable), activity | **Build** as a per-member handover brief, using the caller's permissions |
| **D. Change Impact Explainer** | Moderate: workload engine, due dates. No dependencies or milestones | **Build** for reassignment, due-date and weight changes. It shows workload and deadline effects computed by the canonical engine, and states plainly that it cannot see dependencies |
| **B. Decision Memory** | None today. It needs a new Appwrite collection, which is a production schema change | **Defer.** Can't be verified without the staging project. Inferring decisions from comments would make history up. Design notes are in the report |
| **C. Commitment vs Reality** | Weak: original due dates and sprints are not recorded | **Defer.** Prerequisite: record due-date changes in activity metadata. That logging is added in this round so the feature becomes possible later |

## 5. Priorities

1. Security upgrades (S1–S4), with a full regression run.
2. Bottleneck Detective, Change Impact and Handover, with API, UI and AI tools, all respecting membership checks.
3. AI assistant: new tools, a clearer prompt, a confirmation flow for task updates, and honest answers about missing data.
4. UI/UX: accessibility names, real states, dark mode, consistent cards and colours, mobile fixes.
5. Tests for every new behaviour, plus the reports.
