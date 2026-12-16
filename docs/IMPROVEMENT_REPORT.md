# Jira Masala: Improvement Report

Branch: `improve/intelligence-and-quality`, based on `fix/qa-audit-and-reliability` at `4626d07`. It is committed locally and not yet pushed, merged or deployed. No production data, Appwrite settings or cleanup scripts were touched.

Companion documents:
- [IMPROVEMENT_AUDIT.md](IMPROVEMENT_AUDIT.md): the baseline findings
- [INSIGHTS.md](INSIGHTS.md): the new features
- [TESTING_REPORT.md](TESTING_REPORT.md): exact test results
- [IMPROVEMENT_PROGRESS.md](IMPROVEMENT_PROGRESS.md): the working log

## 1. What was broken (and is now fixed)

| # | Defect | Impact | Fix |
|---|---|---|---|
| S1 | `next@14.2.14` had 26+ advisories, including a middleware authorisation bypass, SSRF, RSC denial of service and XSS. No 14.x release fixes them all | Security | Upgraded to Next 15.5.31 with React 19 |
| S2 | `hono@4.6`: RegExpRouter could skip wildcard middleware, and `mount()` paths could bypass it | Security | hono 4.13.27 |
| S3 | `zod@3`: memory exhaustion on oversized constrained collections | Denial of service | zod 4.6.7, with the resolver and validator packages updated |
| S4 | Transitive advisories in `undici`, `cross-spawn`, `source-map-js` and Next's bundled `postcss` | Security | Refreshed the packages, plus a `postcss` override. `npm audit --omit=dev` now reports **0** |
| F1 | **Any member could delete a project**, and the cascade removed every story, comment and notification in it | Unauthorised destructive action | Admin-only on the server (403); hidden in the UI for members |
| F12 | Kanban moves logged one summary entry with no story id or statuses | Activity log and status history empty for most moves; the "Status Changed" filter never matched | One entry per status change, with the id and both statuses |
| F13 | The AI's `proposeTaskUpdate` proposals were never rendered | AI-suggested edits silently disappeared | New review card: Apply/Dismiss, impact shown, result checked against the saved story, no double-apply |
| F2 | Edit and delete appeared on every comment, though the API allows only the author | Actions that always failed | Shown only to the author; the app's confirm dialog replaces `window.confirm` |
| F3 | Dashboard showed a rise in overdue stories in green, and the main number used the invalid class `3xl` | Misleading signal; small numbers | Colours follow meaning; `text-3xl` |
| F4 | Errors on the stories list, notifications and members list looked like "no data" | Silent failures | Error states with Retry |
| F5 | The join page said "Project not found" for a bad invite | Confusing | "Invite link is invalid or has expired" |
| F7 | The story description dropped line breaks, and Cancel kept the draft | Data looked wrong | `whitespace-pre-wrap`; Cancel resets |
| F8 | `PageLoader` used `h-screen` inside the shell | A full extra screen of scroll | `min-h-[50vh]` |
| F9 | The global error page put a `Link` inside a `Button` and had no retry | Broken click target | `asChild`, plus Try again |
| F10 | Four mutations failed with no feedback | Silent failures | Error toasts |
| F11 | The edit-story modal rendered empty when the story was missing | Blank dialog | Error card with Close |

## 2. New capabilities

All three are evidence-based and read-only, built only on recorded data, and each states its limits. Details are in [INSIGHTS.md](INSIGHTS.md).

1. **Bottleneck Detective**, on the Insights page and every project page. It finds:
   - review queues;
   - work stalled in progress;
   - overdue work concentrated on one person;
   - open work concentrated on one person;
   - stories due but not started;
   - stories owned by people who left.

   Each finding comes with evidence, linked stories, a likely effect, a suggested action, and a measured or approximate flag.
2. **Change Impact Explainer**, in the edit-story dialog and the AI update card. It shows workload before and after for both people on a reassignment (`calculated`), plus deadline effects (`calculated` or `estimate`).
3. **Handover brief**, from the Insights page or "Prepare handover" in the members list. It covers:
   - open work by urgency, and what needs attention;
   - unanswered questions;
   - recent discussion and recently finished work;
   - colleagues with the lightest workload;
   - Copy as text.

**Why these three out of the five proposed:** the data supports them. Decision memory needs a new collection (a production schema change, so it goes through staging first). Commitment versus reality needs due-date history, which is now being recorded so it can be built later.

## 3. AI assistant

- New read-only tools: `getBottlenecks`, `getHandoverBrief` and `explainChangeImpact`. Each checks membership and that projects, members and stories belong to the workspace.
- `proposeTaskUpdate` now covers due date and a reason, and renders a review card with confirm, apply and verify steps.
- Prompt changes:
  - route stuck, handover and what-if questions to the new tools;
  - never claim a change was made;
  - say when the app does not record something (dependencies, sprints, decisions);
  - report evidence instead of inventing causes.
- The scripted test model covers the new flows, so the real server pipeline is tested without an external model.

## 4. Architecture changes

- `src/features/insights/` is a new feature module:
  - `lib/` holds the pure engines;
  - `server/` holds data loading and routes;
  - `api/` holds the query hooks;
  - `components/` holds the UI.
- `src/lib/workload.ts`: the canonical workload formula, moved unchanged out of the AI tools module (still re-exported there) so pure engines and tests can import it without server code.
- Activity metadata on a story update now records `previousDueDate`/`newDueDate` and `previousAssigneeId`/`newAssigneeId` when they change.
- Shared UI primitives: `SectionCard`, `InlineError`/`EmptyState` and `ThemeProvider`.
- `ResponsiveModal` now requires an accessible title.
- Framework: Next 15 async request APIs (`cookies()`, `headers()`, `searchParams`); the nuqs 2 adapter; react-day-picker 9.

## 5. Security improvements

- Framework and library advisories closed (S1–S4). Production audit: 0 vulnerabilities.
- Project deletion is admin-only (F1).
- New endpoints:
  - 401 without a session, 403 for non-members, 400 for references across workspaces, 404 for missing stories;
  - unknown change fields rejected (`.strict()`);
  - all of it covered by tests.
- AI tools return errors, not data, across workspaces (tested).
- AI edits cannot bypass review: `proposeTaskUpdate` has no server-side execute, and the user applies it through the normal PATCH. That path keeps its membership and cross-workspace checks and the `expectedUpdatedAt` conflict guard.
- Removed a `console.log` that printed project data in the browser.
- **Not changed** (outside this round, needs the real Appwrite instance): the collection-level Appwrite permissions (staging plan F2).

## 6. UI/UX improvements

- **Accessibility:**
  - every modal has an accessible name;
  - icon-only buttons are labelled;
  - clickable `<div>`s and SVGs became buttons;
  - status is no longer signalled by colour alone;
  - the notifications dropdown works with the keyboard;
  - global search is a combobox with arrow keys and Enter;
  - auth inputs have labels;
  - the sidebar uses list items with `aria-current`.
- **Dark mode** works: Light/Dark/System in the account menu, light by default. Main surfaces use theme tokens.
- **Mobile:** the page title shows below `lg`; the menu button is labelled; the floating AI button no longer covers pagination.
- **Consistency:** one icon set in the navigation, destructive colour for destructive actions, darker due-date shades (4.5:1 contrast), and dashboard trend colours that follow meaning.
- **States:** loading, empty and error states (with retry) on the members list, stories, notifications, the edit modal and the insights panels.

## 7. Performance

- Kanban and Calendar load on demand. First-load JS dropped from 444 kB to 369 kB on the project page, and from 344 kB to 258 kB on My Stories.
- Change impact skips the activity-history read, since it does not need it. The impact query runs only when a value has really changed, and after a 400 ms pause in typing.

## 8. Tests

Exact results are in [TESTING_REPORT.md](TESTING_REPORT.md). Added in this round:
- 20 unit tests for the engines;
- 12 API tests for the insights endpoints;
- 5 API tests for the AI insight tools;
- 3 API tests for project permissions;
- 14 Playwright journeys.

One existing expectation changed on purpose (BUG-21 E2E): members may now open a colleague's menu, but it offers only "Prepare handover". The test still asserts that no admin or removal actions appear.

## 9. What could not be verified here

- **Real Appwrite:** every test uses the in-memory emulator. On staging, check:
  - the `metadata` attribute size of `activities` (new keys add up to about 150 characters);
  - that `Query.greaterThanEqual("$createdAt", …)` behaves on the real server;
  - that the comments index on `taskId` exists for the handover query.

  The staging steps are in [STAGING_VERIFICATION_PLAN.md](STAGING_VERIFICATION_PLAN.md).
- **Real AI models (Gemini/OpenAI):** only the scripted model was used. On staging, check that a real model:
  - picks the new tools for "what's blocking us" and "handover for X";
  - calls `proposeTaskUpdate` instead of claiming a change was made.
- **Visual review in dark mode:** light mode is the default. Many secondary components still use fixed neutral greys and need a visual pass before dark is promoted.
- **Next 15 on Render:** the build and E2E pass locally against a production build, but no deployment was made.

## 10. Remaining risks and recommended next steps

1. Run the staging plan against a separate Appwrite project, including the permission probe (staging plan §5.5) for direct Appwrite access.
2. Dev-only advisories remain:
   - Vitest 3 (`tinypool`, `@vitest/mocker`): npm's resolver crashes when installing Vitest 4 alongside the `overrides` block;
   - ESLint 8 (`glob`): needs the ESLint 9 flat-config migration, also required before Next 16 (`next lint` is deprecated).
3. Product decisions still open from the QA round: POT-05/06/07/11, the last-admin rule, and mention matching. Also whether project renaming should become admin-only too.
4. Decision memory: proposed design in INSIGHTS.md. Build it after the staging schema workflow is in place.
5. Notifications are not sent for Kanban status changes (only for edits made in the form). Left as is to avoid notification noise; decide deliberately.

## 11. Commits

See `git log 4626d07..HEAD`:

| Commit | Summary |
|---|---|
| `0a5a363` | Upgrade to Next 15.5 and React 19 to close framework security advisories |
| `0f1e31f` | Add bottleneck, change-impact and handover insight engines and API |
| `f9ac991` | Bring insights into the app and the AI assistant; make AI story edits reviewable |
| `c8b5621` | Polish UI states, accessibility and theming; make project deletion admin-only |
| (final) | Lazy-load Kanban and Calendar; reports and documentation |
