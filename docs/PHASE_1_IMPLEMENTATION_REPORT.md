# Phase 1 Implementation Report: Core Corrections and Story Dependency Engine

- **Branch:** `improve/intelligence-and-quality`, local only. Phase 1 has not been pushed.
- **Base:** `31fdb80`.
- **Not done:** no merge, no deploy. No production Appwrite or environment change. No cleanup scripts were run.

---

## 1. Correctness issues fixed

| Issue | Before | After |
|---|---|---|
| **Priority vs estimate** | `weight` meant three different things: size in the forms (1–13); priority in the badges (1–5, with 8 and 13 shown as "Unweighted"); and "high priority" at ≥4 in the health engine. The AI story plan card labelled 8 "High". Unweighted stories counted as 1 point in one engine and 3 in another | One module, `src/lib/story-scales.ts`. **Estimate** is the stored `weight`, in points; values are kept exactly (a legacy 4 shows as "4 pts"), and an unestimated story counts as 3 everywhere. **Priority** is a new optional field: Urgent, High, Medium, Low or none. Existing stories have no priority and are neutral; nothing is inferred from weight. Forms, badges, table columns, filters, the dashboard, health, insights, AI schemas, the prompt and the review cards all use the two fields consistently |
| **Finished stories shown as overdue** | A Done story read "Overdue · 10 days ago" | `isTerminal()` and `isOverdue()` decide everywhere. Finished stories show their date without overdue or urgency styling, and the dashboard says "Done". Health, analytics, insights and the AI already excluded finished stories; this is now covered by regression tests |
| **Project page duplication** | About 4,200 px: health metrics, then a risk list, then a bottleneck list repeating the same risks, then the board | A one-line summary (health, done/total, overdue, blocked, top risk) and tabs: **Stories** (the default), **Health & risks** and **Dependencies**. The health card's risk list is hidden there because the Bottleneck Finder reports the same situations with evidence, and the bottleneck panel's counts are hidden because the health card shows them. The tab is in the URL. The board now starts under 500 px from the top (tested) |
| **Dark-mode logo** | The "Jira" half of the logo vanished | An inline `Logo` component whose wordmark uses the current text colour. Used in the sidebar, auth, standalone and legal layouts. Verified in tests: rgb(15, 23, 42) in light mode and rgb(248, 250, 252) in dark |
| **Server-side pagination** | `GET /api/tasks` loaded every story and filtered in memory | `limit`, `offset`, `sort` and `order` read one page and return the exact total. The order has a stable `$id` tie-breaker, so pages never repeat or skip a story. Filters (priority, estimate, calendar day or range) run on the server. The table pages on the server, with the page and sort in the URL; it resets on filter change and clamps an out-of-range page. The dashboard reads the 10 newest stories. The board and calendar read a bounded list of 1,000 and say when it was cut off |

## 2. New functionality: Story Dependency Engine

See [STORY_DEPENDENCY_ENGINE.md](STORY_DEPENDENCY_ENGINE.md) for the full design.

- **Data:** a new `dependencies` collection with one document per edge. The document ID is derived from the pair, so duplicates are impossible even under races.
- **API:** read one story's links, read the project graph, create and delete. Validation rejects:
  - self links (400);
  - duplicates (409);
  - direct and indirect cycles (409, naming the loop);
  - stories from another workspace (400, revealing nothing).

  Links across projects of the same workspace are allowed. A post-write cycle check undoes a race between opposite links.
- **Graph engine:** pure and iterative; every operation is O(V + E). It covers cycle detection, explaining the loop, upstream and downstream traversal with distances, the longest unfinished chain, and map layers.
- **Safe rollout:** until the collection exists in an Appwrite project, reads behave as "no dependencies" and cascades skip it, so stories, deletes and insights keep working. Only creating a link answers 503.
- **Deletion safety:** deleting a story, a project (including cross-project edges) or a workspace removes its edges, and moving a story updates them.
- **UI:**
  - **Story page:** a Dependencies panel drawn as a flow (blocked by, then this story, then blocking), with a status pill, search-to-add on both sides and labelled remove buttons.
  - **Edit dialog:** the same panel.
  - **Create dialog:** an optional "Blocked by" picker.
  - **Kanban and table:** "Blocked" and "Blocks N" badges.
  - **Project → Dependencies:** a layered map, readable on phones, with no new library.
- **Intelligence wired to real links:**
  - **Bottleneck Finder:** blocked stories, key blockers, overdue blockers (with downstream), the longest chain, and unblocked-but-not-started stories. All are evidence-backed, and blockers in other projects are named but not counted.
  - **Change Impact:** direct dependents separated from downstream ones; a calculated conflict when a dependent is due before the blocker's new date; downstream slips labelled as estimates; "unblocks …"; reassignment effects. Nothing else is changed.
  - **Handover brief:** "Blocked by" and "Others waiting on them".
  - **AI assistant:** a new read-only `getDependencies` tool, and `explainChangeImpact` now includes dependency effects. The prompt covers blocked stories, top blockers, what must finish first, and what happens if X slips N days. It forbids inferring links or claiming changes.

## 3. Files changed

Commits `b0b8af5` (part 1) and the Phase 1 commits after it. 70+ files in total.

**New:**
- `src/lib/story-scales.ts`
- `src/components/logo.tsx`
- `src/features/dependencies/**` (types, graph, service, route, hooks, `story-dependencies`, `story-picker`, `dependency-map`)
- `src/features/tasks/components/story-badges.tsx`, `story-fields.tsx`, `dependency-indicator.tsx`
- Docs: `docs/STORY_DEPENDENCY_ENGINE.md`, `docs/PHASE_1_IMPLEMENTATION_REPORT.md`, `docs/PROJECT_IMPROVEMENT_LOG.md`
- Tests:
  - `tests/unit/story-scales.test.ts`
  - `tests/unit/dependency-graph.test.ts`
  - `tests/unit/insights-dependencies.test.ts`
  - `tests/api/stories-list.test.ts`
  - `tests/api/dependencies.test.ts`
  - `tests/e2e/phase1.spec.ts`

**Removed:** `src/features/tasks/components/task-weight-badge.tsx`; the `TaskWeight` enum, replaced by `TaskPriority`.

**Changed (main ones):**
- **Tasks:** route (list, create, update, populate), schemas, types, forms, columns, data table, filters, view switcher, Kanban card, overview, date display.
- **Health:** `project-health.ts` and its UI.
- **Insights:** engines, service, routes and components.
- **AI:** tools, prompt, scripted model and the three review cards.
- **Cascades:** `cascade.ts`.
- **Layouts and pages:** the four layouts (logo), the project page and the story page.
- **Configuration:** `config.ts`, `.env.example` (which also gained the previously missing `NOTIFICATIONS_ID` and `COMMENTS_ID`), the test environments, and the staging plan schema table.

## 4. Database changes

All changes are additive. Nothing existing is modified or removed.

| Change | Collection | Production status |
|---|---|---|
| New optional attribute `priority`: enum URGENT/HIGH/MEDIUM/LOW, nullable | `tasks` | **Not applied.** The code saves without it if it is missing |
| New indexes `key(weight)`, `key(priority)`, `key(dueDate)`, `key(name)` | `tasks` | **Not applied.** Server-side sort and filter need them on real Appwrite |
| New collection `dependencies` plus 5 indexes | — | **Not applied.** Reads treat a missing collection as empty |
| New environment variable `NEXT_PUBLIC_APPWRITE_DEPENDENCIES_ID` | — | **Not set** (build time) |

**No data migration is required.** `weight` keeps its values and meaning (an estimate), and `priority` starts empty.

**Rollback:** redeploy the previous build. The new attribute and collection can stay; nothing else depends on them.

## 5. Tests and results

Final run on 2026-12-17:

| Check | Baseline (start of Phase 1) | Final |
|---|---|---|
| TypeScript | 0 errors | **0 errors** |
| ESLint | clean | **clean** |
| Vitest (unit + API) | 151 / 151 (14 files) | **214 / 214 (20 files)** |
| Production build | OK | **OK** |
| Playwright | 53 / 53 | **63 / 63** |
| `npm audit --omit=dev` | 0 vulnerabilities | **0 vulnerabilities** |

**New tests (63 unit/API and 10 E2E):**
- **Unit:**
  - scales: estimate, priority, terminal status and overdue;
  - graph: cycles, diamonds, traversal, chains, and 5,000-link performance;
  - dependency-aware Bottlenecks, Change Impact and Handover.
- **API:**
  - priority storage, the "attribute missing" fallback, priority and overdue in health;
  - pagination (no repeats or skips, a single read per page, server sort and filters, bounds, membership);
  - dependencies: CRUD, self, duplicate, direct and indirect cycles, concurrent duplicates, cross-project links, 401/403/400 isolation, cascades, project moves, an unmigrated collection, and insights end to end.
- **E2E (`phase1.spec.ts`):**
  - create a link in the UI, see blocked status on the story, the Kanban card, the Bottleneck Finder and the map, check Change Impact, finish the blocker, see it unblock;
  - indirect cycle refused with the loop named, and link removal;
  - creating a story already blocked;
  - 403 across workspaces;
  - priority and estimate editing and filtering;
  - a finished story never shown as overdue;
  - server pagination with the page and sort in the URL and an out-of-range page clamped;
  - project page layout;
  - dark-mode logo;
  - no horizontal overflow on a phone.

**Existing tests updated on purpose (behaviour changed, not hidden):**
- `phase-b-ai.test.ts`: the AI proposal's "weight 2" is now `estimate: 2`. It used to be called `priority`, which was the bug.
- `insights.test.ts` and `insights.spec.ts`: the limitation text now says whether dependencies are recorded.
- `analytics.spec.ts` and `insights.spec.ts`: health content lives on the project's Health & risks tab.
- `frontend.spec.ts` BUG-32: the logo is an inline SVG. The test checks it renders at a fixed height, which is what prevents layout shift; there is no `<img loading>` any more.

**Bug found by the new tests and fixed during Phase 1:** a deep link to a page past the end showed "Showing 26–5 of 5"; the page is now clamped.

### 5.1 Playwright

The final full run passed 63/63: the 53 existing tests (5 updated on purpose, listed above) plus the 10 new Phase 1 journeys. The previous full run, before those updates, showed 61/63; the two failures were outdated assertions, not regressions.

## 6. Performance

- **Table:** reads one page from Appwrite. A test asserts a single tasks read per request, where it used to read every story.
- **Dashboard:** reads 10 stories instead of all of them.
- **Board and calendar:** bounded at 1,000 instead of unbounded.
- **Dependency summaries:** computed only for the stories on the page, in batched queries.
- **First-load JS:** about the same (project page 372 kB, tasks 262 kB). The dependency UI is small and adds no library.

## 7. Security

- Every dependency endpoint is membership-checked. Links across workspaces are impossible, and the error reveals nothing about the other story. Unknown fields are rejected.
- The deterministic edge ID prevents duplicates under races, and the post-write cycle check prevents race-created cycles.
- The pagination limit is capped at 100 and the offset at 100k, so large requests can't be used for abuse.
- The AI reads dependencies through the same membership checks. It cannot change other stories, because `proposeTaskUpdate` still requires the user to apply it.
- No secrets, credentials or environment values were added to the code or docs.

## 8. Remaining issues and staging verification required

The following are **not verified on real Appwrite or a real AI model**. All testing used the in-memory emulator and the scripted model.

1. Create `tasks.priority`, the four new `tasks` indexes, and the `dependencies` collection with its indexes on a **staging** project ([STAGING_VERIFICATION_PLAN.md](STAGING_VERIFICATION_PLAN.md) §5.3).
2. On staging, confirm:
   - pagination with `orderAsc("$id")` as a tie-breaker and `offset` works on your Appwrite version;
   - `Query.isNull("priority")` matches stories without the attribute value;
   - updating `priority` to `null` clears it;
   - the 409 on a duplicate deterministic ID;
   - the `collection_not_found` error code/type matches `isMissingCollection()`.
3. A real model should answer "which stories are blocked?" and "what happens if we delay X by 3 days?" using `getDependencies` and `explainChangeImpact`.
4. **Known gaps:**
   - AI story plans still do not save `dependsOn` as real links;
   - there is no story side panel yet;
   - the full dark-mode visual pass is still pending (only the logo was fixed);
   - the board and calendar use a bounded list, not incremental loading;
   - the Project Health "Top Risks" items that have no bottleneck equivalent (deadline pressure, high-priority backlog) are no longer shown on the project page. They are still reflected in "What to prioritize next" and in the health score, and they remain in the health API and AI tool.
5. **Dev-only advisories** from the previous phase remain (Vitest 3 and ESLint 8).

## 9. Recommended next phase

**Phase 2: Flow metrics and the delivery forecast** (backlog JM-106, then JM-201):
- Cycle time, review wait and throughput from the recorded status history.
- A Monte Carlo P50/P70/P90 forecast per project with a calibration backtest.

Dependencies and estimates are now trustworthy inputs. The longest unfinished chain bounds how early a project can possibly finish, which makes the forecast meaningfully better than a throughput-only one.

A small Phase 1.1 should come first:
- persist AI story-plan `dependsOn` as links;
- add the story side panel;
- verify the schema on staging.
