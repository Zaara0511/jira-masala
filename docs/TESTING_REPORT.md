# Testing Report

Branch `improve/intelligence-and-quality`. Final validation was run on 2026-12-17 on the local machine.

## Final results

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | exit 0, 0 errors |
| ESLint | `npm run lint` | exit 0, "No ESLint warnings or errors" |
| Unit + API | `npx vitest run` | **123/123 passed** in 14 files, on two consecutive runs (see note) |
| Production build | `npm run build` (Next 15.5.31) | exit 0 |
| End-to-end | `npm run test:e2e` (E2E build, then Playwright, Chromium) | **46/46 passed** |
| Production dependency audit | `npm audit --omit=dev` | **0 vulnerabilities** |
| Full dependency audit | `npm audit` | 8 dev-only: tinypool and `@vitest/mocker` via Vitest 3, and glob via ESLint 8 |

**Note on Vitest.** During the combined final run, the machine's load average was 21. Two AI tests that normally finish in about 0.5 s hit the 15 s timeout, and Vitest also reported `Timeout calling "onTaskUpdate"`. Once the load had dropped, the full suite was run twice by itself, and both runs passed 123/123. Nothing was changed between those runs. The failures are recorded here rather than hidden.

The log lines `[api] Unhandled error: … boom / db down` and `[oauth] Could not create session` come from tests that deliberately exercise failure paths.

## What kind of testing this is

| Layer | Real or simulated |
|---|---|
| Appwrite | **Simulated**: an in-memory emulator (`tests/emulator/appwrite-emulator.ts`). Vitest reaches it through an intercepted `fetch`; Playwright through HTTP |
| AI model | **Simulated**: a scripted model, only active when `AI_PROVIDER=mock` and `ALLOW_MOCK_AI=1` are both set. It drives the app's real tools and real streaming pipeline |
| App server, routes, auth, permission checks, UI | **Real**: the production Next build in Playwright, and the real Hono app in Vitest |

Nothing here verifies a real Appwrite project or a real Gemini/OpenAI model. See "Still to verify" below.

## Tests added in this round

### Unit: `tests/unit/insights.test.ts` (20 tests)
- **Status history:** exact time from history; creation-time fallback; approximate when history doesn't cover the current status; metadata parsing that ignores malformed and no-op entries.
- **Bottlenecks:**
  - a review queue with evidence and ordering;
  - one story in review is not a queue;
  - the stalled threshold;
  - overdue concentration using the canonical workload score;
  - work concentration only when others exist;
  - not-started-but-due and orphaned assignee;
  - the "nothing stuck" headline and its limitations;
  - severity sorting.
- **Change impact:** before and after for both people, matching `computeWorkloadScore`; a past due date warns; an earlier deadline is labelled an estimate; no change gives no effect; DONE removes the story from workload.
- **Handover:** urgency ordering and flags; other people's stories excluded; unanswered versus answered questions (thread reply, inline answer, a follow-up question that doesn't count as an answer); URLs and code are not treated as questions.

### API: `tests/api/insights.test.ts` (12 tests)
- 401 without a session on all three endpoints.
- 403 for a member of another workspace.
- 400 for a project or member from another workspace, or a reassignment preview to a non-member.
- 404 for a missing story, and 400 for unknown change fields.
- Read-only: no story or activity changes.
- Kanban bulk move logs one `status_changed` per story with metadata, and the bottleneck report measures review time from it.
- A pure reorder logs one summary entry.
- A story PATCH records old and new due date and assignee.
- A handover brief built from real comments, including an unanswered question.
- A reassignment preview for both people.
- A non-admin member can read their own workspace's insights.

### API: `tests/api/ai-insights.test.ts` (5 tests)
- "What is blocking us?" calls `getBottlenecks` on real data and answers with the evidence.
- "Prepare a handover for me" goes through `getMembers` and `getHandoverBrief`.
- "Move story X to review" calls `proposeTaskUpdate` and writes nothing.
- `getBottlenecks`, `getHandoverBrief` and `explainChangeImpact` return errors across workspaces, including a project from another workspace.

### API: `tests/api/project-permissions.test.ts` (3 tests)
- A member's project delete gets 403 and nothing is deleted.
- A member can still rename a project.
- An admin's delete cascades.

### Playwright: `tests/e2e/insights.spec.ts` (9 tests)
- Project page bottleneck panel: evidence, severity, limitations and a story link.
- A healthy project shows "no bottleneck".
- Insights → Handover: choose a member, see the unanswered question and flags, and the selection is kept in the URL.
- Members → "Prepare handover".
- Edit story shows the impact preview, and Save still works.
- An AI-proposed update changes nothing until applied, is verified after Apply, and cannot be applied twice.
- Dismissing leaves the story untouched.
- On a phone: the page title and a labelled menu, with `aria-current`.
- A non-member gets 403 from the insights API.

### Playwright: `tests/e2e/ui-polish.spec.ts` (5 tests)
- Dark mode toggles and persists across a reload.
- Only the author sees comment edit and delete, with the app's confirm dialog.
- A member sees no Delete Project button, and the API returns 403.
- Dialogs have accessible names; keyboard search with Enter opens the story.
- Icon-only controls have names.

### Changed expectation
`tests/e2e/api-reliability.spec.ts`, BUG-21. Members can now open a colleague's menu, because it contains "Prepare handover". The test still asserts that no "Remove …" or "Set as Administrator" items appear for a member. The behaviour changed on purpose; the security property did not.

## Progression during the work

| Point | Vitest | Playwright |
|---|---|---|
| Start (branch base) | 83/83 | 32/32 |
| After Next 15 / React 19 upgrade | 83/83 | 32/32 |
| After insights engines and API | 115/115 | not run |
| After insights UI and AI | 120/120 | 38 passed, 3 failed on test selector mistakes; all fixed and re-run 9/9 |
| After UI polish | 123/123 | 45 passed, 1 failed (a new "Create story" label collided with the AI test's button; renamed to "New story"); re-run 9/9 |
| Final | 123/123 | 46/46 |

## Still to verify on staging

These need real credentials and must not run against production. Follow `docs/STAGING_VERIFICATION_PLAN.md` with a separate Appwrite project.

1. **Activity metadata size:** the `activities.metadata` attribute holds the new keys. Worst case is about 200 characters.
2. **Range query:** `Query.greaterThanEqual("$createdAt", …)` on activities works on the real server version.
3. **Indexes:** an index on `comments.taskId`. Without it, handover queries are slow on large workspaces.
4. **Real model, bottlenecks:** a real model answers "what's blocking us?" by calling `getBottlenecks`.
5. **Real model, handover:** a real model answers "handover for X" by calling `getHandoverBrief`.
6. **Real model, edits:** a real model proposes an edit with `proposeTaskUpdate` and never claims it was applied.
7. **Next 15 on the host:** the app builds and starts on Render with Node 18.18 or later (Next 15 requires it).
8. **Dark mode:** a visual review before promoting it from opt-in.
