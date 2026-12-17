# Feature Backlog

Source: [PRODUCT_EVALUATION_AND_ROADMAP.md](PRODUCT_EVALUATION_AND_ROADMAP.md).

- **Priority:** P0 = correctness, P1 = Tier 1, P2 = Tier 2, P3 = Tier 3, P4 = Tier 4.
- **Complexity:** L, M or H.
- **Status:** Proposed until approved. Phase 1 items are marked Done or Partly done (see `PHASE_1_IMPLEMENTATION_REPORT.md`).

## P0: Correctness

| ID | Name | Problem | Expected outcome | Priority | Complexity | Dependencies | Status |
|---|---|---|---|---|---|---|---|
| JM-000 | Priority / Estimate split | `weight` means size in forms, priority in badges and the health engine, and defaults to 1 or 3 depending on the code path. Weights 8 and 13 show as "Unweighted" | Separate `priority` and `estimate` fields, one shared scale module, and a migration (dry-run by default). **Needs your decision on the mapping of existing values** | P0 | M | Staging Appwrite project | Done (Phase 1): no mapping needed. `weight` stays the estimate, unchanged; `priority` is new and starts empty |
| JM-001 | Done is never overdue | Finished stories display "Overdue" on the dashboard and in the table | Due-date display respects status everywhere | P0 | L | None | Done (Phase 1) |
| JM-002 | Dark-mode finish | Logo text invisible in dark mode; secondary components still use fixed greys | Dark mode visually reviewed and promotable | P0 | L | None | Partly done (Phase 1: logo fixed; full dark-mode pass pending) |
| JM-003 | Live deploy matches `main` | The OAuth symptom suggests Render runs a build older than `a4da226` | Verified deploy source and auto-deploy settings | P0 | L | Render access (manual) | Proposed |
| JM-004 | Server-side pagination | `GET /api/tasks` loads every story into memory | Cursor pagination; table and Kanban load incrementally | P0 | M | None | Done for the table (Phase 1); board and calendar use a bounded list (1,000) with a notice |

## P1: High impact, practical

| ID | Name | Problem | Expected outcome | Priority | Complexity | Dependencies | Status |
|---|---|---|---|---|---|---|---|
| JM-101 | **Story dependencies (blocked by)** | Bottlenecks, Change Impact, Handover and the AI all state "dependencies not recorded" | Link and unlink with cycle prevention; blocked badges; blocked-chain bottleneck rule; downstream deadline warnings in Change Impact; AI story plans persist `dependsOn` | P1 (**recommended first**) | M | Staging collection `dependencies` | Done (Phase 1), except AI story plans saving `dependsOn` as links (pending) |
| JM-102 | Project page restructure and story side panel | The project page is about 4,200 px, with Health and Bottlenecks duplicating facts | Board, Health & Insights and Activity tabs; merged risks panel; stories open in a side sheet | P1 | L–M | None | Done (Phase 1: tabs and summary; story side panel pending) |
| JM-103 | Review requests | Review-queue findings can't say who should act | `reviewerId`, a review-requested notification, a "Waiting on me" view, and review queues grouped by reviewer | P1 | L–M | Staging attribute | Proposed |
| JM-104 | Parent/child stories | AI story plans create unlinked stories; no roll-up | `parentId`, a subtask list, parent progress, and story plans that set the parent | P1 | L–M | Staging attribute | Proposed |
| JM-105 | Story keys (`JM-123`) | Stories have no human-readable reference | Atomic per-project keys shown everywhere and searchable | P1 | L–M | Staging attributes | Proposed |
| JM-106 | Flow metrics | Status history is recorded but not visualised | Cycle time, review wait, throughput and a cumulative flow chart, each marked measured or approximate | P1 | M | Activities index (verify) | Proposed |
| JM-107 | WIP limits | No explicit signal for overloaded columns | Soft per-column limits, warnings on the board, and a bottleneck signal | P1 | L | None (or a project setting) | Proposed |

## P2: Strong differentiation

| ID | Name | Problem | Expected outcome | Priority | Complexity | Dependencies | Status |
|---|---|---|---|---|---|---|---|
| JM-201 | Probabilistic delivery forecast | Due dates are hopes, with no stated confidence | P50/P70/P90 completion dates from the team's own throughput (Monte Carlo), a calibration backtest, and a "not enough data" state | P2 | H | JM-106 | Proposed |
| JM-202 | Fact-based async standup digest | Standups repeat what the tool already knows | Daily per-member digest from status history, comments and mentions; optional labelled AI narration | P2 | M | Scheduler (later), JM-501 for email | Proposed |
| JM-203 | Evidence-linked AI answers | AI prose can't be verified quickly | Answers cite stories as clickable chips, with a "Show data" view of the tool output | P2 | M | None | Proposed |
| JM-204 | Decision log | Decisions are lost in comments | "Mark as decision", a decisions tab, decisions in Handover, and an AI tool | P2 | M | Staging collection `decisions` | Proposed |
| JM-205 | Action command palette | Power users can't act from the keyboard | ⌘K runs actions: create, assign, move, navigate, ask the AI | P2 | M | None | Proposed |

## P3: Advanced AI and automation

| ID | Name | Problem | Expected outcome | Priority | Complexity | Dependencies | Status |
|---|---|---|---|---|---|---|---|
| JM-301 | Critical path and scenario planner | Single-edit impact can't evaluate a plan change | Critical path and slack; multi-change what-if covering forecast, workload and broken dependency deadlines, without saving | P3 | H | JM-101, JM-000, JM-201 | Proposed |
| JM-302 | AI evaluation harness | Real-model behaviour is untested | Seeded scenarios run against real models with tool-use, safety and citation assertions; reports kept over time | P3 | M | Staging API keys, budget | Proposed |
| JM-303 | Natural-language saved views | Filters are basic and can't be saved | NL turns into a validated filter object (editable chips); saved views | P3 | M | `savedViews` collection; labels (JM-000) | Proposed |
| JM-304 | Workflow rules | Repetitive manual updates | Trigger, condition and action rules executed through the validated mutation paths | P3 | H | JM-103 (useful) | Proposed |
| JM-305 | GitHub integration | Code and work items are disconnected | PR linking by story key; PR opened or merged moves the story (configurable); signed webhooks | P3 | H | JM-105 | Proposed |

## P4: Long-term

| ID | Name | Problem | Expected outcome | Priority | Complexity | Dependencies | Status |
|---|---|---|---|---|---|---|---|
| JM-401 | Cycles with commitment snapshot | No time-boxing; "did we deliver what we planned?" is unanswerable | Cycles; start-of-cycle snapshot; carried-over and scope-creep reporting | P4 | H | Staging collections | Proposed |
| JM-402 | Commitment vs Reality | Planning accuracy is invisible | Planned vs delivered and due-date slip rates per project, never ranked per person | P4 | M | JM-401, or due-date history (recorded since `0f1e31f`) | Proposed |
| JM-403 | Capacity calendar | Workload ignores time off | Absences feed workload and forecasts; Handover is suggested before leave | P4 | M | Staging collection | Proposed |
| JM-404 | Realtime board | Changes need a refresh | Appwrite Realtime updates reconciled with the query cache | P4 | M | Appwrite Realtime permissions | Proposed |
| JM-405 | Living project brief | Project context is scattered | Shareable brief: goal, health, decisions, risks, key people | P4 | M | JM-204 | Proposed |
| JM-501 | Stale-work nudges and email digest | Stale work and old questions go unnoticed | Configurable nudges and a weekly digest by email | P4 | M | Email provider | Proposed |
| JM-502 | Semantic search and duplicate detection | Keyword search misses related work | "Similar stories" and duplicate warnings at create time | P4 | H | Vector store (new infrastructure); privacy review | Proposed |

## Phase 2 (delivered)

| ID | Name | Problem | Expected outcome | Priority | Complexity | Dependencies | Status |
|---|---|---|---|---|---|---|---|
| JM-600 | Role-based access control | Only ADMIN and MEMBER roles; no owner, viewer, project roles or private projects; inconsistent checks; AI tools not workspace-bound | Owner/Admin/Member/Viewer plus per-project roles; granular permissions in one model; server enforcement everywhere, including AI; role-management UI; dry-run migration | P0 | H | Staging: members.role enum, projectMembers, projects.isPrivate | Done locally (staging verification pending) |
| JM-601 | Server-key database access | Collection permissions may let users bypass the API via Appwrite directly | DB calls use a server API key; collections closed to users | P0 | M | Staging | Proposed |
| JM-602 | Fix the project-page navigation race | A story link click sometimes does not navigate (pre-existing) | Root cause found and fixed; the test retry removed | P1 | M | None | Proposed |
