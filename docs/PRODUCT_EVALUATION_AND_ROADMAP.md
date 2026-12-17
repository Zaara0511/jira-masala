# Jira Masala: Product Evaluation and Roadmap

Branch reviewed: `improve/intelligence-and-quality` at `31fdb80`. Date: 2026-12-17.
Method:
- Read the source.
- Ran the production build against the in-memory Appwrite emulator with realistic seed data and captured 11 screens (desktop, mobile, dark).
- Checked competitor claims with web searches; sources are listed at the end.

No application code, schema or environment was changed for this review.

> **Update, Phase 1 (2026-12-17):** delivered, and verified locally against the emulator. See [PHASE_1_IMPLEMENTATION_REPORT.md](PHASE_1_IMPLEMENTATION_REPORT.md).
> - Tier 0 items 0.1, 0.2 and 0.5 are done; 0.3 is partly done (logo); 0.4 needs Render access.
> - JM-101 Story dependencies is done, and is wired into the Bottleneck Finder, Change Impact, Handover and the AI assistant.
> - JM-102 is done for the tabs and summary.
> - The ratings below are the **pre-Phase-1** baseline and have not been re-scored.

---

## 1. Executive summary

Jira Masala is a **well-tested, honestly engineered project tracker with a promising "explain the work" layer**, but it is **not yet a differentiated product**. Its foundations are better than most portfolio projects:
- typed RPC;
- consistent server-side authorisation;
- 151 Vitest and 53 Playwright tests against a purpose-built Appwrite emulator;
- reviewed AI writes.

Its data model, though, is too thin for the intelligence it aims to offer. There are no dependencies, no parent/child links, no iterations, no labels, and one overloaded `weight` field that means three different things in three places.

**Overall: 6.0 / 10.**

The single most important insight from this review: *every intelligent feature you want (forecasting, impact analysis, real bottleneck detection) is capped by the data model, not by the AI.* The roadmap therefore starts by fixing the data model, then builds intelligence on top of it.

**Recommended first feature: Story dependencies ("blocked by").** Reasons are in §8.

---

## 2. Current application assessment (verified)

### What exists and works

| Area | Implementation (verified in code) |
|---|---|
| Architecture | Next 15 App Router, React 19, Hono API at `/api/[[...route]]` with a typed `hc` client, TanStack Query, nuqs URL state, shadcn/Radix |
| Data | Appwrite collections: workspaces, members, projects, tasks, activities, notifications, comments, plus an images bucket. Session-scoped database client per request |
| Authorisation | `requireMember`/`requireAdmin`/`requireProjectInWorkspace` on every route. Workspace IDs come from stored documents. Cross-workspace references give 400. Project and workspace deletion are admin-only |
| Stories | Create, edit, delete, bulk Kanban move, table with filters, calendar with "+N more", idempotent create (`requestId`), optimistic-concurrency guard (`expectedUpdatedAt`) |
| Collaboration | Threaded comments with @mentions, notifications (assignment, status, mention), activity log with filters |
| Analytics | Dashboard counts, project health score (0–100, risks, priorities, workload chart), canonical workload formula (`src/lib/workload.ts`) |
| Insights | Bottleneck Finder (6 rules, with evidence, measured or approximate), Change Impact preview (workload before and after, deadline effects), Handover Brief (urgency ordering, unanswered questions) |
| AI | Vercel AI SDK v7 with Gemini or OpenAI. 11 tools that read real data through the user's session. Every write goes through a review card (`proposeStory`, `proposeStoryPlan`, `proposeTaskUpdate`). Timeouts, abort handling and quota errors are covered |
| Quality | 151 unit/API and 53 E2E tests. Emulator with fault injection and a simulated OAuth provider. A scripted model drives the real AI pipeline. Docs for QA, staging, insights and OAuth |

### Defects found during this review (new)

These were seen in the running UI, not just in the code.

1. **`weight` has three meanings.**
   - The create and edit forms offer **1, 2, 3, 5, 8, 13** (Fibonacci size: Trivial to Very large).
   - The badge maps **1–5 to priority** (5 = "Critical") and shows **8 and 13 as "Unweighted"**. On the seeded dashboard, three stories weighted 8 display as unweighted.
   - The health engine treats weight ≥ 4 as **"high priority"** and a missing weight as **1**.
   - The workload engine treats a missing weight as **3**.

   Result: priority, size and workload disagree with each other.
2. **Finished stories show as "Overdue".** `TaskDate` ignores status: "SSO spike" (Done) reads "Overdue · 10 days ago" on the dashboard and in the table.
3. **The project page is about 4,200 px tall.** Project Health and Bottlenecks repeat the same facts (overdue count, workload concentration) before the board starts, so the board is the last thing on the page.
4. **In dark mode the "Jira" half of the logo is invisible** (dark text on a dark background).
5. **The AI headline can disagree with the project panel.** "What's blocking us?" runs workspace-wide unless a project is in context, so it can headline a different finding from the project panel. This is correct behaviour, but confusing.

### Structural gaps (confirmed absent: zero code references)

- **Data model:** sprints/cycles, story dependencies, parent/child stories (AI story plans create unlinked stories), labels, attachments on stories, time estimates or tracking, human-readable story keys.
- **Integrations and infrastructure:** realtime updates, email delivery, webhooks and integrations, API rate limiting.
- **Pagination:** `GET /api/tasks` loads every matching story into memory (`listAllDocuments`), and so do analytics and insights. There is no server-side pagination.

---

## 3. Detailed rating (critical)

| # | Category | Score | Why |
|---|---|---|---|
| 1 | Overall product quality | **6.0** | Solid and careful, but a user feels like they are using a simplified Jira with smart panels attached. The weight inconsistency and "Done but overdue" undermine trust in the numbers the product is built around |
| 2 | UI/UX design | **6.0** | Clean shadcn base, consistent tokens, real empty, error and loading states, accessible names. Missing: information hierarchy (the project page is a wall of panels), density controls, keyboard-first flows, story detail as a side panel, bulk actions. Dark mode is unfinished |
| 3 | Frontend engineering | **6.5** | Feature modules, typed RPC end to end, URL state, lazy Kanban and Calendar. Weaknesses: several 400–500-line client components (`create-task-form`, `story-plan-preview`, `ai-assistant`), duplicated health and bottleneck presentation, no list virtualisation |
| 4 | Backend engineering | **6.5** | Consistent error model (401/403/404/409/400), access helpers, idempotency, ordered retryable cascades, read-only insight endpoints with tests. Missing: rate limiting (including on AI cost), server-side pagination and aggregation, background jobs, transactions (cascades are best-effort) |
| 5 | Database architecture | **4.5** | The weakest area. A flat `tasks` collection with no relations. Activity `metadata` is a JSON string, which makes history queries fragile. One overloaded `weight`. Collection permissions are not verified against direct Appwrite access (staging plan F2). Indexes are undocumented beyond the staging plan |
| 6 | AI integration | **6.5** | Above average: tools read real data under the user's permissions, deterministic engines do the maths, writes are reviewed and verified, honesty rules are in the prompt. Missing: an evaluation suite against a real model (only a scripted model is tested), citations from answers to source stories, conversation memory, and per-user cost and rate controls. The 170-line system prompt is a maintenance risk |
| 7 | Feature originality | **5.5** | The concepts exist elsewhere: monday.com markets risk and dependency agents, ClickUp writes AI standups, Linear has project health. What is distinctive is the execution: evidence lists, "measured vs approximate", and explicit limitations. That is a real but subtle differentiator |
| 8 | Technical complexity | **6.0** | Non-trivial: concurrency guard, idempotent AI creates, date-only timezone semantics, status-history reconstruction, emulator with OAuth simulation. No hard distributed-systems or algorithmic problems yet (no forecasting, no graph analysis, no realtime) |
| 9 | Security and reliability | **6.5** | Strong authorisation tests including negative cases, upload validation, CSP, OAuth open-redirect protection, Next 15 with no production advisories. Missing: rate limiting, AI abuse controls, and verification of Appwrite collection permissions. The production deploy appears to lag `main` (OAuth issue) |
| 10 | Performance | **5.5** | Fine at demo scale. Loading all stories per request, client-side filtering, no virtualisation and in-memory analytics will degrade at a few thousand stories per workspace |
| 11 | Scalability | **4.0** | Every aggregate is computed per request from full collection scans. No caching, no precomputed metrics, no background workers. Single region and single Appwrite project |
| 12 | Production readiness | **5.0** | Good test discipline and a staging plan, but no monitoring or error tracking, no rate limits, no email, the deploy process is unclear, and the permission audit is pending |
| 13 | Portfolio and resume value | **7.0** | Clearly above a typical clone: tests, docs, an emulator, reviewed AI writes and honest analytics. It would be 8+ with one genuinely hard feature (forecasting or a dependency graph) and a live demo that matches `main` |
| 14 | Standing out in SDE interviews | **7.0** | Great stories to tell: the reverse-proxy `localhost:10000` OAuth bug, Strict cookies in cross-site redirect chains, idempotent AI writes, the emulator design, timezone-safe dates. To go higher, add a feature with a measurable algorithm and a written trade-off analysis |

**Overall: 6.0 / 10.** Engineering discipline is roughly 7/10. The product model and differentiation are roughly 5/10.

---

## 4. Competitor comparison

What the competitors offer is based on the sources at the end, or on their long-documented core features (sprints, dependencies, automation and integrations in Jira and Linear). Vendor marketing claims are labelled as such.

### 4.1 What they have that Jira Masala lacks

| Capability | Jira | Linear | ClickUp | Asana | monday.com | Jira Masala |
|---|---|---|---|---|---|---|
| Iterations / sprints | Sprints | Cycles | Sprints | Goals and portfolios rather than sprints | Sprint templates | — |
| Dependencies | Yes (Advanced Roadmaps / Plans) | Blocking relations | Yes | Yes | Yes, plus an AI "Dependency Risk Detector" (vendor claim) | — |
| Flow analytics | Control chart (cycle time), cumulative flow | Insights | Dashboards | Reporting | Dashboards | Counts only. Status history is recorded but not charted |
| Project status updates | Goals and updates | Project updates with On Track / At Risk / Off Track health, plus the Pulse feed | Docs and updates | Status updates | Updates | Computed health score only. No human-written updates |
| AI standups and summaries | Rovo | — | **AI StandUps** from task data | Smart summaries | AI features | Handover brief (per person, deterministic) |
| AI agents taking work | **Agents in Jira** (generally available per Atlassian), including third-party coding agents | Integrations | Super Agents | AI Studio routing using workload data | Agents | Review cards only. AI never acts alone |
| Automation | Jira Automation | Workflow rules | Automations | Rules | Automations | — |
| Git integration | Dev panel | Deep GitHub/GitLab | Yes | Integrations | Integrations | — |
| Realtime, mobile, email, SSO | Yes | Yes | Yes | Yes | Yes | — |

### 4.2 Where Jira Masala is simpler or more effective

- **Explainability.** Every bottleneck finding carries checkable evidence, linked stories, a "measured vs approximate" flag and explicit limitations, such as "dependencies are not recorded". The vendor pages reviewed describe risk *levels* with explanations (monday.com, per UC Today). None that we found document provenance of time-in-status or what the analysis cannot see. *Not a new concept, but a better implementation opportunity.*
- **AI writes are always reviewed and verified.** After Apply, the saved story is compared with the proposal. Competitors are moving toward autonomous agents. A product built on "AI proposes, humans approve, the system verifies" is a coherent counter-position for teams that need control.
- **Change Impact preview inside the edit dialog.** Workload before and after for both people, before saving. Capacity views exist (Asana Universal Workload, monday Workload view), but a per-edit preview at the moment of decision is a less common placement. It was not verified as unique.
- **Handover brief.** Unanswered questions plus needs-attention, per person. ClickUp's AI StandUps summarise activity; a handover-specific brief that excludes nothing and invents nothing is a niche they don't target directly.

### 4.3 Meaningful advantages today

Honestly, these are small. The advantages are *trustworthiness and focus*, not breadth. A small team cannot win on breadth against these products. It can win on **"the PM tool that tells you the truth about your plan, and shows its working."**

### 4.4 Gaps competitors don't address particularly well

These are judgements from the research, not proven gaps:

1. **Forecasts with stated confidence based on your own history.** For example, "70% likely to finish by Jan 20, based on your last 8 weeks of throughput". Jira shows cycle time and Linear shows cycle progress, but probabilistic delivery forecasting is mostly left to plugins and spreadsheets.
2. **Honest data-quality signals.** Telling the team *which numbers are unreliable* (missing estimates, untracked status changes, stale stories) instead of hiding uncertainty behind a score.
3. **Decision memory tied to work items** without a separate wiki.
4. **Async standups generated from facts**, separating what changed from what someone wrote.

### 4.5 Hard but valuable for a small team

- A dependency graph with critical-path and slack calculation.
- A Monte Carlo delivery forecast with a backtesting report that shows the forecast was calibrated.
- GitHub integration (PR state moves stories) with webhook signature verification and idempotency.
- Realtime collaborative board with conflict handling (the concurrency guard already exists).

---

## 5. Feature opportunities (24)

Each entry is labelled as one of:
- **New concept** for this product category (not claimed unique industry-wide);
- **Better implementation** of something competitors have;
- **Smart combination** of common features.

### A. AI-powered project intelligence

**F01. Evidence-linked AI answers.** *Better implementation.*
- **Problem:** AI answers are prose. Users can't verify them, and the model can paraphrase wrongly.
- **How it works:** Tools already return story IDs. The UI renders cited stories as chips under each answer, and a "Show data" toggle reveals the tool output used. The prompt asks the model to cite by index rather than name.
- **Scenario:** "Why is Payments late?" The answer cites 3 overdue stories and 1 review queue, each clickable.
- **Value:** Trust, and fast verification.
- **Difference from today:** Answers are text-only today.
- **Competitors:** Rovo and Brain cite sources in search contexts. Citations from PM analytics are less common.
- **Complexity:** Medium. **Impact:** High.
- **Requirements:** Tool-output schema with stable IDs, an answer renderer, prompt changes, eval cases.

**F02. AI evaluation harness.** *Developer-facing; new for this project.*
- **Problem:** Real-model behaviour is unverified. Only the scripted model is tested.
- **How it works:** A fixed set of seeded workspaces and questions, run against Gemini and OpenAI nightly or on demand. Assertions cover which tools were called, that no write tool executed without review, that no IDs appear in text, and that the answer cites the right stories. Results are stored as a report.
- **Value:** Prompt and model changes become measurable. This is a strong interview topic.
- **Competitors:** Internal practice, not a user feature.
- **Complexity:** Medium. **Impact:** Medium for users, High for engineering quality.
- **Requirements:** API keys in CI secrets (staging only), a cost budget, a transcript store.

**F03. Natural-language saved views.** *Smart combination.*
- **Problem:** Filtering is limited to status, assignee, weight and date, and nothing can be saved.
- **How it works:** "Overdue backend work assigned to Ben, due this month" becomes a validated filter object through a structured-output call. Zod checks it, the user sees it as editable chips, and it can be saved. The AI never queries data directly.
- **Competitors:** Jira JQL (expert syntax), Linear filters. NL-to-filter exists in some tools.
- **Complexity:** Medium. **Impact:** Medium.
- **Requirements:** A `savedViews` collection, a filter DSL, labels (F10) for richer filters.

### B. Team collaboration

**F04. Fact-based async standup digest.** *Better implementation* (vs ClickUp AI StandUps, Linear Pulse).
- **Problem:** Standups repeat what the tool already knows.
- **How it works:** Per member, a deterministic digest built from activity and status history:
  - moved yesterday;
  - in progress now;
  - blocked (once dependencies exist);
  - waiting for their review;
  - questions addressed to them.

  An optional AI narration is clearly labelled. The digest is delivered in-app, and later by email.
- **Difference from today:** The Handover brief is on demand and per person. This is daily and team-wide.
- **Complexity:** Medium. **Impact:** High.
- **Requirements:** Status history (exists), a scheduled job (new), email (F20, optional).

**F05. Decision log.** *Smart combination.*
- **Problem:** "Why did we do X?" gets lost in comments.
- **How it works:** "Mark as decision" on a comment creates a decision record (title, reason, author, linked stories, superseded-by). Decisions get a project tab, appear in Handover and are exposed as an AI tool. The design is already in `docs/INSIGHTS.md`.
- **Competitors:** Wikis and Confluence. Decisions are rarely structured in PM tools.
- **Complexity:** Medium. **Impact:** Medium.
- **Requirements:** A `decisions` collection (a schema change via staging).

**F06. Review requests.** *Better implementation.*
- **Problem:** The bottleneck finder detects review queues, but stories have no reviewer, so "who should act?" is unanswerable.
- **How it works:** An optional `reviewerId` on a story. Moving a story to In Review asks for a reviewer and notifies them. A "Waiting on me" view lists them. The review-queue finding names the reviewers and their wait times.
- **Competitors:** Code-review tools do this; PM tools rarely model a review owner.
- **Complexity:** Low–Medium. **Impact:** High for teams that use In Review.
- **Requirements:** A new attribute, notification type, view and engine change.

### C. Task and sprint management

**F07. Story dependencies ("blocked by").** *Common feature, high leverage here.*
- **Problem:** The biggest analytical blind spot. Bottlenecks, impact and forecasts all state "dependencies are not recorded".
- **How it works:** A `dependencies` collection (`blockerId`, `blockedId`, `workspaceId`) with cycle prevention. The story page shows "Blocked by" and "Blocks". Kanban cards show a blocked badge. The AI story plan's existing `dependsOn` is persisted.
- **Unlocks:**
  - a "blocked chain" bottleneck rule;
  - Change Impact that lists downstream stories whose deadlines become infeasible;
  - critical path (F21).
- **Competitors:** All five have dependencies.
- **Complexity:** Medium. **Impact:** High.
- **Requirements:** New collection and indexes, graph utilities, UI.

**F08. Parent/child stories.** *Common.*
- **Problem:** AI story plans create a story and subtasks with no link, so progress roll-up is impossible.
- **How it works:** `parentId` on stories, roll-up progress on the parent, and the story plan sets it.
- **Complexity:** Low–Medium. **Impact:** Medium.
- **Requirements:** New attribute and index, UI tree, cascade rules.

**F09. Cycles with a commitment snapshot.** *Common, plus a better implementation.*
- **Problem:** There is no time-boxing, so "did we deliver what we planned?" can't be answered.
- **How it works:** Two-week cycles. At cycle start, a snapshot of the committed stories and their estimates is stored. At the end: delivered, carried over and added mid-cycle (scope creep). This feeds Commitment vs Reality (F12).
- **Competitors:** Jira sprints, Linear cycles.
- **Complexity:** High. **Impact:** High.
- **Requirements:** `cycles` and `cycleSnapshots` collections, board filters.

**F10. Split Priority from Estimate, and add labels.** *Correctness foundation.*
- **Problem:** Defect 1 in §2. Also, nothing can be categorised (frontend, bug, customer).
- **How it works:**
  - `priority` (Urgent, High, Medium, Low, None) and `estimate` (Fibonacci points), migrated from `weight` with an explicit mapping;
  - labels as a multi-value attribute;
  - one shared module for scales, used by forms, badges, health, workload and AI.
- **Complexity:** Low–Medium. It includes a data migration, so it is risky. **Impact:** High (correctness).
- **Requirements:** Schema change and a migration script (dry-run by default, like the existing scripts).

### D. Project analytics

**F11. Flow metrics: cycle time, time in status, cumulative flow.** *Common in Jira; new here.*
- **Problem:** Status history is now recorded (Kanban moves included) but not visualised.
- **How it works:** A server endpoint computes per-story cycle time (In Progress to Done) and review wait, plus a cumulative flow series from activity entries. Charts use the existing recharts. "Measured vs approximate" is carried through.
- **Competitors:** Jira control chart and CFD.
- **Complexity:** Medium. **Impact:** Medium–High. It is a prerequisite for forecasting.
- **Requirements:** History parsing (exists in `flow.ts`), an index on activities `(workspaceId, entityType, $createdAt)`.

**F12. Commitment vs Reality.** *Better implementation.*
- **How it works:** Uses cycle snapshots (F09) or due-date history (recorded since `0f1e31f`). Shows planned vs delivered, slipped stories, how often due dates move, and per-project planning accuracy. It is never ranked per person.
- **Complexity:** Medium. **Impact:** Medium.
- **Requirements:** F09 or about 4+ weeks of due-date history.

### E. Developer productivity

**F13. GitHub integration.** *Common* (Linear, Jira).
- **How it works:**
  - a GitHub App, plus webhooks with signature verification;
  - branch or PR title containing a story key (F14) links the PR;
  - PR opened moves the story to In Review, and merged moves it to Done (configurable);
  - PR links appear on the story.
- **Complexity:** High. **Impact:** High for software teams.
- **Requirements:** F14, a webhook endpoint, secrets management, idempotent event handling.

**F14. Human-readable story keys (`JM-123`).** *Common; prerequisite.*
- **How it works:** A per-project prefix and counter, assigned atomically with a counter document and retry on conflict. Shown everywhere and searchable.
- **Complexity:** Low–Medium (the atomic counter in Appwrite is the tricky part). **Impact:** Medium.

### F. Automation

**F15. Workflow rules.** *Common.* Trigger, condition, action. For example: when moved to In Review, notify the reviewer; when overdue, add a label. Actions run server-side through the same validated mutation paths. **Complexity:** High. **Impact:** Medium.

**F16. WIP limits.** *Common* (Kanban tools). Per-column soft limits with a visual warning, and the bottleneck finder uses them as an explicit signal. **Complexity:** Low. **Impact:** Medium.

### G. Knowledge management

**F17. Living project brief.** *Smart combination.* An auto-assembled page combining goal, current health, open decisions (F05), top risks, recent changes and key people. It is deterministic, with optional AI narration, and can be shared as a link. **Complexity:** Medium. **Impact:** Medium.

**F18. Semantic search over stories and comments.** *Common in AI tools.* Embeddings stored outside Appwrite (pgvector or a hosted vector store) power "find similar stories" and duplicate detection at create time. **Complexity:** High (new infrastructure, privacy). **Impact:** Medium.

### H. Project risk detection

**F19. Probabilistic delivery forecast.** *Better implementation; strongest differentiator.*
- **Problem:** Due dates are hopes. Teams need "how likely are we to hit Jan 20?"
- **How it works:**
  - Monte Carlo simulation over the team's own weekly throughput (stories or points, from F11);
  - the result is P50, P70 and P90 completion dates for a project's remaining scope;
  - a backtest panel shows how past forecasts performed (calibration);
  - minimum-data rules, so the tool says "not enough history" instead of guessing.
- **Competitors:** Mostly plugins and spreadsheets. Not a core native feature in the products reviewed (not exhaustively verified).
- **Complexity:** High. **Impact:** High.
- **Requirements:** F11. Optionally F10 estimates.

**F20. Stale-work nudges and weekly digest email.** Stories untouched for N days, open questions older than N days, and reviews waiting more than N days, sent to the right person. **Complexity:** Medium (email infrastructure via Appwrite Messaging or Resend). **Impact:** Medium.

### I. Advanced planning and simulation

**F21. Critical path and scenario planner.** *Better implementation.*
- **How it works:** With dependencies (F07) and estimates (F10), compute the critical path and slack. A scenario mode lets the user try several changes at once without saving: move Ben to Mobile, cut scope X, push date Y. It shows the forecast (F19), workload (canonical engine) and broken dependency deadlines. It extends today's single-edit Change Impact.
- **Complexity:** High. **Impact:** High.

**F22. Capacity calendar (time off).** Members mark absences. Workload and forecasts use the real capacity, and Handover is suggested automatically before planned leave. **Complexity:** Medium. **Impact:** Medium.

### J. User experience

**F23. Action command palette.** ⌘K becomes an action palette, not only search: create story, assign to…, move to…, go to project, run "what's blocking us". Keyboard-first, Linear-style. **Complexity:** Medium. **Impact:** Medium–High for power users.

**F24. Project page restructure, plus a story side panel.** Tabs (Board, Health & Insights, Activity). One merged "Health & Bottlenecks" panel, removing the duplicated facts. Stories open in a side sheet instead of navigating away. **Complexity:** Low–Medium. **Impact:** High (daily usability).

**F25. Realtime board.** Appwrite Realtime subscriptions for tasks and comments, reconciled with TanStack Query. Conflicts are already guarded by `expectedUpdatedAt`. **Complexity:** Medium. **Impact:** Medium.

---

## 6. Prioritised roadmap

Scored on user value, differentiation, feasibility, cost, dependencies and portfolio impact.

### Tier 0: Correctness (do first; not "features")

| # | Item | Why |
|---|---|---|
| 0.1 | **F10 Priority / Estimate split** (labels optional) | The numbers on every screen disagree today |
| 0.2 | Done stories are never "Overdue" (`TaskDate`, dashboard list) | Trust in the UI |
| 0.3 | Dark-mode logo; finish the dark pass | Visible polish defect |
| 0.4 | Confirm Render deploys `main` (OAuth evidence suggests a stale build) | The live demo is the portfolio |
| 0.5 | Server-side pagination for `GET /api/tasks` | Scalability floor |

### Tier 1: High impact, practical

1. **F07 Story dependencies**
2. F24 Project page restructure and story side panel
3. F06 Review requests
4. F08 Parent/child stories
5. F14 Story keys
6. F11 Flow metrics
7. F16 WIP limits

### Tier 2: Strong differentiation

8. **F19 Probabilistic delivery forecast** (after F11)
9. F04 Fact-based async standup digest
10. F01 Evidence-linked AI answers
11. F05 Decision log
12. F23 Action command palette

### Tier 3: Advanced AI and automation

13. F21 Critical path and scenario planner (after F07, F10, F19)
14. F02 AI evaluation harness
15. F03 Natural-language saved views
16. F15 Workflow rules
17. F13 GitHub integration

### Tier 4: Long-term

18. F09 Cycles, then F12 Commitment vs Reality
19. F22 Capacity calendar
20. F25 Realtime board
21. F17 Living project brief
22. F20 Stale nudges and email digest
23. F18 Semantic search

---

## 7. Top 10 implementation plans

All plans reuse the existing stack: Hono routes with `requireMember`, Appwrite collections created through the staging workflow (`docs/STAGING_VERIFICATION_PLAN.md`), pure engines under `src/features/*/lib` with unit tests, emulator-backed API tests, and Playwright journeys. No new infrastructure unless stated.

### 1. F07 Story dependencies (recommended first)

- **Database:** a new `dependencies` collection with `workspaceId`, `projectId`, `blockerId`, `blockedId`, `createdBy`. Indexes on `(workspaceId)`, `blockerId` and `blockedId`. Use a separate collection rather than an array on the task: it is queryable both ways and avoids write contention on the task document.
- **Backend:**
  - `POST /api/dependencies` validates that both stories are in the same workspace (same pattern as BUG-01), rejects self-links, and rejects cycles with a DFS over the workspace graph;
  - `DELETE /api/dependencies/:id`;
  - task GET returns `blockedBy` and `blocks`;
  - task delete cascades its dependencies (existing `cascade.ts` pattern);
  - activity entries for link and unlink.
- **Engines:**
  - a pure `graph.ts` for adjacency, cycle detection and topological order;
  - Bottlenecks: a new "blocked chain" rule (an open blocker that is overdue or stalled, with blocked stories waiting);
  - Change Impact: when a due date moves later, list blocked stories whose due dates now precede their blocker's;
  - remove the "dependencies not recorded" limitation where it no longer applies.
- **Frontend:**
  - a "Dependencies" card on the story page with search-to-link;
  - a "Blocked" badge on Kanban cards and table rows;
  - the story plan preview persists `dependsOn` after creation.
- **AI:** the `getTasks` output includes `blockedBy`. A new read-only tool `getDependencyChain`. The prompt drops "dependencies are not tracked" for linked stories.
- **Security:** membership checks on both ends, rejection across workspaces, and every cycle is rejected server-side.
- **Tests:**
  - graph unit tests (cycles, diamonds, long chains);
  - API tests for 401/403/400 (cross-workspace, self, cycle) and cascade on delete;
  - engine tests for the blocked-chain rule;
  - E2E: link stories, see the badge, see the impact warning, unlink.
- **Risks:** graph size (cap at about 5k edges per workspace and compute per request; cache later); UI clutter.

### 2. F10 Priority / Estimate split (Tier 0)

- **Database:** `priority` (enum) and `estimate` (integer, Fibonacci). Keep `weight` read-only during migration.
- **Migration:** `scripts/migrate-weight.ts`, dry-run by default and `--apply` to write, like `normalize-due-dates.ts`. Mapping: form values 1/2/3/5/8/13 become `estimate`, and `priority` stays None unless explicitly set. **The mapping needs your decision** (see the backlog).
- **Code:** one `src/lib/scales.ts` used by badges, forms, health (`HIGH_WEIGHT_THRESHOLD` becomes priority ≥ High) and workload (estimate replaces weight, with one default), and by the AI tool schemas.
- **Tests:** a migration dry-run snapshot; badge rendering for every value; engine parity tests.
- **Risk:** existing production data semantics. Run on staging first.

### 3. F24 Project page restructure and story side panel

- **Frontend:**
  - tabs Board | Health & Insights | Activity, with the active tab in the URL;
  - merge the risks from `ProjectHealth` and `BottleneckPanel` into one list, dropping facts that appear in both;
  - a story `Sheet` opened via a `?story=` param, reusing the task detail components.
- **Backend:** none.
- **Tests:** E2E for tab navigation, deep links, and side panel open/edit/close; keyboard Escape closes the panel.
- **Risk:** existing E2E selectors need updating.

### 4. F06 Review requests

- **Database:** a `reviewerId` attribute on tasks.
- **Backend:**
  - PATCH validates that the reviewer is a member;
  - moving to In Review without a reviewer is allowed but flagged;
  - a notification type `REVIEW_REQUESTED`.
- **Engine:** the review-queue finding groups by reviewer, with each reviewer's oldest wait.
- **Frontend:** a reviewer picker in the edit form and Kanban move dialog, and a "Waiting on me" filter.
- **Tests:** API validation, notification creation, engine grouping, E2E.

### 5. F11 Flow metrics

- **Backend:** `GET /api/insights/flow?workspaceId&projectId&weeks=` returns cycle-time percentiles, review wait, weekly throughput and a cumulative flow series. History parsing reuses `flow.ts` and `statusChangeFromActivity`.
- **Database:** verify or create the composite index on activities. Consider moving status changes into a dedicated `statusTransitions` collection, so metrics don't depend on parsing JSON strings.
- **Frontend:** Insights → Flow tab with recharts (already a dependency), showing measured vs approximate.
- **Tests:** engine fixtures with known cycle times; percentile edge cases; empty-history messaging.

### 6. F19 Probabilistic delivery forecast

- **Engine (pure):**
  - Monte Carlo over the last N weeks of throughput (bootstrap sampling), 10k runs, seeded RNG for deterministic tests;
  - outputs P50, P70 and P90 dates;
  - minimum history of 4 weeks with at least 1 completion per week, otherwise "not enough data".
- **Backend:** `GET /api/insights/forecast?projectId`. A backtest endpoint replays past weeks to report calibration.
- **Frontend:** a forecast card on the project page ("70% by Jan 20"), with an explanation drawer showing the method and data window.
- **AI:** a read-only `getForecast` tool, with the prompt requiring probabilities to be stated as probabilities.
- **Tests:** deterministic seeded results; known-distribution sanity checks; insufficient-data paths.
- **Risk:** misinterpretation. The design must avoid presenting P50 as a promise.

### 7. F04 Fact-based async standup digest

- **Engine:** a pure `standup.ts` over status history, comments and mentions for the last working day (timezone-aware via `src/lib/dates.ts`).
- **Backend:** `GET /api/insights/standup?workspaceId&date=`. A scheduled generation later (Render cron), with email via F20.
- **Frontend:** Insights → Standup tab, with per-member sections and a copy button.
- **AI:** optional narration, labelled "AI summary", that may only restate facts already in the digest (no new claims, no internal IDs).
- **Tests:** weekend and timezone boundaries, empty days, privacy (workspace scope only).

### 8. F08 Parent/child stories

- **Database:** a `parentId` attribute plus an index. Only one level for now (simpler UI and queries).
- **Backend:** validate same workspace and project, no self or cycle; cascade policy on parent delete (orphan or delete, a product decision); roll-up computation.
- **Frontend:** a subtask list on the story page; a progress bar on the parent card; the story plan sets `parentId`.
- **Tests:** validation, roll-up, cascade, the story plan flow end to end.

### 9. F14 Story keys

- **Database:** `projects.keyPrefix`, a counter document per project, and `tasks.key`.
- **Backend:** assign the key in `POST /api/tasks` by atomically incrementing the counter (update with `expectedUpdatedAt`-style retry), plus a backfill script.
- **Frontend:** keys shown on cards, the table and the story header; search supports keys.
- **Risk:** concurrency. Use the emulator's fault injection to test retries.

### 10. F01 Evidence-linked AI answers

- **Backend:** tool outputs keep `id`. The streaming response forwards tool outputs (already present as `tool-output-available` parts).
- **Frontend:** the message renderer maps `[1]`-style citations, or detected story names, to chips linking to stories, with a "Show data" collapsible.
- **Prompt:** "cite stories by [n] from tool results".
- **Tests:** scripted-model cases asserting that citations render and link correctly; F02 covers real models.

---

## 8. Recommended first feature: Story dependencies (F07)

Do the Tier 0 correctness fixes alongside or before it. The weight split needs your mapping decision; the others are small.

Why dependencies first:

1. **It removes the biggest stated blind spot.** Three shipped features (Bottlenecks, Change Impact, Handover) and the AI prompt explicitly say "dependencies are not recorded". Dependencies upgrade all of them at once, so it is the highest leverage per line of code.
2. **It unlocks the differentiating roadmap.** Critical path and scenario planning (F21) need it, and forecasting (F19) becomes far more meaningful with it.
3. **It is table stakes.** All five competitors support it, and its absence is the first thing an experienced engineer would notice.
4. **It is feasible with the current architecture.** One collection, one pure graph module, existing access helpers, existing test infrastructure.
5. **It has strong interview value.** Graph cycle detection, cross-workspace validation, cascade semantics and data-model trade-offs (edge collection vs embedded arrays) are concrete engineering discussions.

---

## 9. Long-term product vision

**"Jira Masala: the project tracker that tells you the truth about your plan, and shows its working."**

- **Facts first.** Every number states its source and its confidence, measured or approximate, and what it can't see.
- **AI as an analyst, not an actor.** The AI explains, forecasts and proposes. People approve, and the system verifies. This is a deliberate contrast with autonomous agents taking work.
- **Planning as simulation.** Dependencies, estimates, capacity and historical throughput combine into forecasts and what-if scenarios with stated probabilities.
- **Knowledge that survives people.** Handover, decisions and standups are generated from the work itself, so context doesn't leave when someone does.

Within that frame, Jira Masala doesn't need to match Jira's breadth. It needs to be the most trustworthy view of *whether a plan will work*.

---

## Sources (competitor research, 2026-12-17)

- Linear: [Project updates docs](https://linear.app/docs/project-updates), [Initiative and project updates](https://linear.app/docs/initiative-and-project-updates), [Pulse changelog](https://linear.app/changelog/2025-04-16-pulse), [Pulse docs](https://linear.app/docs/pulse)
- Jira: [Control chart](https://support.atlassian.com/jira-software-cloud/docs/view-and-understand-the-control-chart/), [AI agents in Jira](https://www.atlassian.com/blog/announcements/ai-agents-in-jira), [Team '26 founder update](https://www.atlassian.com/blog/company-news/founder-update-team-26)
- ClickUp: [Automate StandUps with Brain AI](https://help.clickup.com/hc/en-us/articles/20011540694551-Automate-StandUps-with-Brain-AI), [AI-powered status updates](https://clickup.com/blog/ai-powered-status-updates-standups/)
- Asana: [AI resource management](https://asana.com/uses/ai-resource-management), [AI Studio resource management guide (community)](https://forum.asana.com/t/automatic-resource-management-with-ai-studio-the-complete-implementation-guide/1093403)
- monday.com: [Portfolio Risk Insights](https://support.monday.com/hc/en-us/articles/22551628427666-The-portfolio-Risk-Insights), [UC Today on AI Risk Insights](https://www.uctoday.com/unified-communications/cutting-through-the-noise-what-sets-monday-coms-ai-risk-insights-apart/), [AI project management](https://monday.com/blog/features/ai-project-management/)

Vendor pages describe their own features. Where only marketing sources were found, the claim is labelled as a vendor claim. Long-standing core features (sprints, dependencies, automation, Git integrations in Jira and Linear) were not re-verified individually.
