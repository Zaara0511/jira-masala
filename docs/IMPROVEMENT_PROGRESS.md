# Improvement mission: progress log

Branch: `improve/intelligence-and-quality`, based on `fix/qa-audit-and-reliability` at `4626d07`.
It has not been pushed or merged, nothing has been deployed, and no production data was touched.

## Done (commits)

| Commit | What |
|---|---|
| `0a5a363` | Next 15.5.31, React 19.3.1, hono 4.13.27, zod 4, nuqs 2, react-day-picker 9, plus the transitive fixes. `npm audit --omit=dev`: 0 vulnerabilities |
| `0f1e31f` | Insight engines (bottlenecks, change impact, handover) and `/api/insights/*`. Fixes Kanban status-change logging. Due-date and assignee changes recorded in activity metadata |
| `f9ac991` | Insights page, project bottleneck panel, handover brief, edit-form impact preview. The AI `proposeTaskUpdate` review card (fixes proposals that were never rendered). Three new AI tools. Members list states. Navigation a11y, mobile header |
| `c8b5621` | UI polish (states, a11y, dark mode, tokens); project deletion made admin-only |
| (final) | Kanban/Calendar loaded on demand; reports and docs |

## Key decisions

- **Next 15.5.31, not 16.** 15.5.31 has no direct advisories. 16 would add a middleware → proxy rename and drop `next lint`, which is more risk than this round needs.
- **Vitest stays on 3.2.7.** npm's arborist crashes (`edgesOut` of null) when resolving Vitest 4 alongside the `overrides` block. The remaining advisories are dev-only: tinypool, `@vitest/mocker`, and glob via ESLint 8.
- **Product features built: A (Bottlenecks), D (Change impact), E (Handover).** B (Decision memory) needs a new Appwrite collection. C (Commitment vs reality) needs due-date history, and that history is now being recorded.
- **Workload formula unchanged.** It moved to `src/lib/workload.ts` and is re-exported from `src/features/ai/server/tools.ts`.
- **Any workspace member may view insights and handovers.** Every story and comment shown is already visible to members.

## Test status (final)

tsc 0 · lint clean · build OK · Vitest 123/123 (twice; two load-induced timeouts in the combined run, see TESTING_REPORT) · Playwright 46/46 · `npm audit --omit=dev` 0.

## Remaining

See IMPROVEMENT_REPORT.md §9–10: staging verification with real Appwrite and real models; dev-only advisories (Vitest 4 install blocked by npm resolver crash; ESLint 9 migration); dark-mode visual pass; open product decisions; decision memory after the staging schema workflow.
