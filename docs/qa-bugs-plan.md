# QA bugs plan (branch `fix/qa-bugs`, from `fix/server-side-data-access` at `3c4499d`)

Re-read this file if the chat is compacted. Tick bugs off as they are fixed.

## Rules (from the request)
- Don't push, merge, deploy, add dependencies, or change the database, Appwrite or Render.
- Keep every G1–G7 security check. Never reveal anything from a private project the user can't see.
- Reproduce or confirm each cause first; if a cause is wrong, say so and fix the real one.
- A regression test for each logic fix: fails before, passes after.
- Small, focused changes. No unrelated refactoring. Don't change the look of the app.
- After each part: type check, lint, unit and API tests, then commit locally.

## Part 1: High priority
- [x] 1. Wrong blocked count: don't count `outsideProject` nodes (ProjectSummary in project client.tsx, dependency-map.tsx); still show them in the map. Done when: 1 blocked story shows 1 even when linked to a blocked story elsewhere.
- [x] 2. Calendar opens on the wrong month: start on the current month; keep the viewed month on refresh / filter change.
- [x] 3. New stories get duplicate positions: POST uses orderAsc("position"); use the highest; handle a column at the 1,000,000 limit. Done when: three new stories in one column get three different positions, in order.
- [x] 4. Kanban moves create duplicate positions: give only the moved card a position between visible neighbours; renumber only when there is no space, including hidden cards, safely on the server. Handle duplicates, empty columns, first/last place, 100 updates per request. Done when: move with a filter on, clear it, order makes sense, no repeated positions.
- [x] 5. Kanban moves may not save: compute next state and payload first, then update screen and save; on failure, put the card back and show a message.
- [x] 6. My Stories shows everyone's stories: default to my stories, clear "Everyone" choice; assignee filter shows the real selection; Refresh, Back, shared links and Home "View all" work. Done when: two members each see only their own by default.

## Part 2: Medium priority
- [x] 7. Status sorting: Backlog, Todo, In Progress, In Review, Done (and reverse), correct across pages.
- [x] 8. Kanban "+": open the form with that column's status; the normal New button must not reuse an old status.
- [x] 9. Date picker: close after choosing, return focus to the button; a clear button on the due date filter only.
- [x] 10. Filters: "Clear filters" when any filter is on; status, assignee, project controlled and visibly reset; statuses in workflow order.
- [x] 11. Mentions: Up/Down, Enter/Tab select, Escape closes; Enter = new line when closed; highlight active person; screen-reader attributes.
- [x] 12. Story form: fix controlled/uncontrolled warnings; required fields still show errors.
- [x] 13. AI auto-fill: no usable story or failure → short friendly message, keep what was typed. Don't change the mock provider.

## Part 3: Wording and small fixes
- [x] 14. Say "story" everywhere users see: toasts, activity, notifications, search, project health, AI suggestions. Don't rename code, routes or stored values.
- [x] 15. Activity: "In Progress", not IN_PROGRESS, including old entries.
- [x] 16. Empty table: "No stories match these filters" only when a filter is on; else "No stories yet" with a create button if allowed.
- [x] 17. Delete dialogs: name the project or story; for a project, say stories, comments and notifications are deleted too, with the story count.

Leave duplicate project names alone.

## Final checks
- [x] Production build and full E2E suite.
- [x] Real browser: drag cards with a filter on, refresh, check order.
- [x] Changed screens in Original light/dark and all four themes at 375 and 1440 px; no text crosses a box border.
- [x] Keyboard only: mentions, filters, date picker.
- [x] Browser console: no new errors or warnings.
- [x] Measure Home, Kanban, My Stories load times on the production build (report only).
- [x] Restart the local app with demo data.

## Final report
1. Table: bug, confirmed cause, fix, test. 2. Real results of every check. 3. Unverified items or wrong causes. 4. A 5-minute click-through checklist.

## Progress log
- 2026-12-22: Bugs 1–8 fixed with regression tests (each shown failing on the old code). Bug 4: a hidden card can sit between visible neighbours, so the server now places moves (POST /api/tasks/:id/move). Bug 6: filter changes also push a history entry so Back undoes them.
- 2026-12-22: Part 2 (bugs 7–13) fixed with regression tests. Bug 12 also made the create form's selects controlled, which Bug 13's auto-fill needs to show its values.
- 2026-12-22: Part 3 (bugs 14–17) fixed with regression tests. Old activity/notification entries are reworded on display (formatActivityText); the Activity category 'tasks' shows as 'stories'.
- 2026-12-22: Final checks done: build OK; E2E 114/114; real-browser drag with a filter OK; 96 theme screens, 0 overflow issues; keyboard tests 9–11 pass; no new console errors (only the known 400s on `/` and the Permissions-Policy notice); load times Home ~2.9 s, Kanban ~3.6 s, My Stories ~2.8 s (local emulator).
