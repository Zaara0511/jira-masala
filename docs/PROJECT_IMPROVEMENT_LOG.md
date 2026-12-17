# Project Improvement Log

A running log of checkpoints, so work can be resumed safely after an interruption.

## Checkpoint 0: before Phase 1 (2026-12-17)

- Branch: `improve/intelligence-and-quality`.
- HEAD: `31fdb80`, the same as `origin/improve/intelligence-and-quality`.
- `main`: `a4da226`, untouched.
- Uncommitted: `docs/PRODUCT_EVALUATION_AND_ROADMAP.md` and `docs/FEATURE_BACKLOG.md` (the evaluation). Both are kept and will be committed with Phase 1.
- Baseline:
  - tsc 0 errors;
  - lint clean;
  - build OK;
  - Vitest 151/151;
  - Playwright 53/53;
  - `npm audit --omit=dev`: 0 vulnerabilities.
- `weight` is referenced in 32 files under `src/` (162 occurrences). See Phase 1, part A.

## Phase 1 plan

1. Priority / Estimate split (backward compatible: `weight` stays the estimate, plus a new optional `priority`).
2. Done stories are never overdue.
3. Project page information architecture.
4. Dark-mode logo.
5. Server-side pagination for the stories table.
6. Story Dependency Engine: data model, API, UI, visualisation.
7. Dependencies wired into Bottlenecks, Change Impact, Handover and the AI.
8. Tests, docs, final validation.

Checkpoints are added below as each part is committed.

## Checkpoint 1: part 1 committed (`b0b8af5`)

Priority / estimate split, "done is never overdue", and server-side pagination. Vitest 173/173.

## Checkpoint 2: Phase 1 complete (2026-12-17)

- Story Dependency Engine: data model, API, graph engine, UI and map.
- Dependencies wired into the Bottleneck Finder, Change Impact, Handover and the AI assistant.
- Project page tabs and summary, and the dark-mode logo.
- Final checks:
  - tsc 0 errors;
  - lint clean;
  - Vitest 214/214 (20 files);
  - build OK;
  - Playwright 63/63;
  - `npm audit --omit=dev`: 0 vulnerabilities.
- Not pushed. No production Appwrite or environment change.
- Next: Phase 1.1 (persist AI story-plan `dependsOn`, story side panel, staging schema verification), then Phase 2 (flow metrics and the forecast). See `PHASE_1_IMPLEMENTATION_REPORT.md` §9.
