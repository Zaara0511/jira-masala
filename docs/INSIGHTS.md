# Insights: Bottlenecks, Change Impact and Handover

Three read-only analyses that help a team see where work is stuck, understand a change before making it, and hand work over without losing context. They use only data the app records. Each one states what it cannot see.

| | Where in the app | API | AI tool |
|---|---|---|---|
| Bottleneck Detective | **Insights → Bottlenecks**, and the panel on every project page | `GET /api/insights/bottlenecks?workspaceId&projectId?` | `getBottlenecks` |
| Change Impact | Edit story dialog ("Impact of this change"); the AI update card | `POST /api/insights/change-impact` | `explainChangeImpact` |
| Handover brief | **Insights → Handover**; Members → ⋮ → *Prepare handover* | `GET /api/insights/handover?workspaceId&memberId&projectId?` | `getHandoverBrief` |

Code:
- Engines (pure, unit-tested): `src/features/insights/lib/`
- Data loading: `src/features/insights/server/service.ts`
- Routes: `src/features/insights/server/route.ts`
- UI: `src/features/insights/components/`

## Data used

| Data | Source |
|---|---|
| Status, assignee, due date and weight of each story | Tasks collection |
| When a story entered its status | Activity log: every status change stores `{previousStatus, newStatus}` with the story id. Kanban moves are recorded too (they were not before this change) |
| Comments, threads and authors | Comments collection |
| Workload score | `src/lib/workload.ts`, the same formula used everywhere ([WORKLOAD_SCORING.md](WORKLOAD_SCORING.md)) |
| Recorded "blocked by" links | Dependencies collection ([STORY_DEPENDENCY_ENGINE.md](STORY_DEPENDENCY_ENGINE.md)) |

**Not available, so never claimed:** sprints, time spent, and recorded decisions. A dependency that was never recorded is never assumed.

### Time in status

Each story's time in its current status is labelled by how it was measured:
- `history`: from a recorded status change. Exact.
- `created`: the story never changed status, so the clock runs from creation. Exact.
- `updated`: history exists, but not for the current status. The last-update time is used, and the result is approximate. Findings that rely on approximate durations are flagged `approximate` and shown with an asterisk.

Status history read from the activity log is limited to the last 180 days.

## Bottleneck Detective

The thresholds live in `BOTTLENECK_RULES`.

| Finding | Rule | Severity |
|---|---|---|
| Review queue | At least 2 stories in review, **and** more in review than in progress, **or** the oldest has waited at least 3 days | High if any of them is overdue or due within 3 days, or someone has waited 7 days or more |
| Stalled in progress | In progress with no status change for 7 days or more | High if any is overdue, or 3 or more stories are stalled |
| Overdue concentration | One member holds 2 or more overdue stories | High at 3 or more, or when their workload is High |
| Work concentration | One member holds at least 50% of open weight, total open weight is at least 10, and others are available | High at 70% or more |
| Due but not started | In Backlog or To do and overdue, or due within 3 days | High if any is overdue |
| Orphaned assignee | Open stories assigned to someone no longer in the workspace | High if any is overdue or due soon |

From recorded dependencies it also reports blocked stories, key blockers, overdue blockers, the longest unfinished chain and unblocked stories not yet started (see [STORY_DEPENDENCY_ENGINE.md](STORY_DEPENDENCY_ENGINE.md)).

Every finding returns:
- evidence (facts you can check in the app);
- the stories involved, linked;
- a likely effect, worded as an estimate;
- a suggested action;
- a confidence flag.

The headline sentence comes from the most severe finding. When nothing qualifies, it says so plainly.

## Change Impact

When a reassignment, due-date, weight or status change is proposed, the preview shows:
- **Workload** before and after, for the current assignee and the new one. This is the canonical formula applied to current data, so it is exact for the case where nothing else changes. Labelled `calculated`.
- **Deadline** effects:
  - becomes overdue immediately;
  - stops being overdue;
  - enters the 3-day window while not started (labelled `estimate`);
  - deadline moves N days earlier or later.
- **Dependencies:** stories that wait on this one, directly and further down the chain, with a warning when a dependent is due before the new date. Effects further down are labelled estimates. See [STORY_DEPENDENCY_ENGINE.md](STORY_DEPENDENCY_ENGINE.md).

Nothing is saved. The edit form still saves exactly as before.

## Handover brief

For one member, optionally limited to one project, the brief shows:
- Open stories, ordered overdue first, then by due date, then In review, In progress, To do, Backlog.
- **Needs attention:** stories that are overdue, due soon, stalled, waiting for review, or carrying an open question.
- **Unanswered questions:** a top-level comment containing a question mark (code and URLs are ignored) counts as answered only if it got a thread reply, or if the next top-level comment from someone else is not itself a question. This is a heuristic and the brief says so.
- Recent discussion and recently finished work, both over the last 14 days.
- The three colleagues with the lightest current workload. This ranks by workload only, not skills, and the brief says so.
- **Copy as text**, for pasting into chat or a document.

## Access rules

- Every endpoint requires a session (401) and membership of the workspace (403).
- A project or member from another workspace is rejected with 400, and a missing story with 404.
- Any workspace member may view insights and handovers. Every story and comment shown is already visible to workspace members.
- The AI tools run the same checks and return an error instead of data when a check fails.

## AI assistant

- "What's blocking us?" → `getBottlenecks`
- "Prepare a handover for Asha" → `getMembers`, then `getHandoverBrief`
- "What happens if I move X to Ben?" → `explainChangeImpact`
- "Move X to review" → `proposeTaskUpdate`. This renders a review card showing:
  - current versus proposed values;
  - the impact;
  - **Apply** and **Dismiss** buttons.

  After Apply, the saved story is compared with the proposal, and the card says "Applied and verified" only when they match. The save uses `expectedUpdatedAt`, so it is refused if someone changed the story in the meantime. An applied card cannot be applied again.

## Deferred, with reasons

- **Decision memory.** It needs a new Appwrite collection, a schema change. Inferring decisions from ordinary comments would make history up. Suggested design:
  - a `decisions` collection with `workspaceId`, `projectId`, `taskIds[]`, `title`, `reason`, `authorId`, `supersededBy`;
  - a "Mark as decision" action on a comment;
  - a `findDecisions` AI tool that searches only that collection.
- **Commitment vs reality.** Original due dates were not recorded. Story updates now store `previousDueDate` and `newDueDate` (and the previous and new assignee) in activity metadata, so planned-versus-delivered reporting becomes possible once enough history has accumulated.
