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
