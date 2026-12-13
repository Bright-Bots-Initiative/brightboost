# #767 — remove the unused backend Vitest install

**Author:** jgoetzmann (with Claude Code)
**Date:** 2026-12-07
**Sprint:** —
**Pod:** Build

## Intent

Resolve OQ-06 the way the owner's 2026-08-21 comment on #767 decided: `backend/package.json` carried `vitest` with no `test` script, while the root `unit` project already collects and runs every `backend/**` test file in `build-and-test`. Remove the package-local install instead of adding a second runner, and record in `docs/ops/ci.md` which suite owns the backend tests. That comment predates #913 (2026-09-07), which added `cd backend && REQUIRE_TEST_DATABASE=1 npx vitest run db.test` to `db-check`. So the backend install was a duplicate, not unused, and removing it moves that required check from Vitest 4.0.16 to the root 3.2.4. That move needs the owner's confirmation in review.

## Prompt

```
Fix GitHub issue #767 "test(backend): add test script for installed vitest (OQ-06)" in Bright-Bots-Initiative/brightboost and open a draft PR. First read and follow the shared issue-fix brief (rules, minimal diff, Red-Green evidence, verification commands, draft-PR format) exactly. Branch: claude/issue-767-remove-backend-vitest.

Issue specifics:
- Read the owner's 2026-08-21 comment on the issue — it supersedes the body: the root Vitest `unit` project already collects backend/** test files (no `include` override in vitest.config.ts), they run in CI's required build-and-test. The decided direction: REMOVE the unused `vitest` devDependency from backend/package.json (no backend `npm test`), and document in the CI suite map (docs/ops/ci.md — find the suite map/tier table; also check #709's referenced docs) that the root `unit` project owns backend/** tests. Re-verify those facts on current main first (`npx vitest list --project unit --filesOnly | grep -c '^backend/'` or equivalent).
- Before removing: check every backend file that imports from "vitest" (and vitest config/types references, backend tsconfig `types`, backend eslint config, Dockerfile.backend, backend scripts like db.test runners — e.g. CI runs `REQUIRE_TEST_DATABASE=1 npx vitest run db.test` — find from which cwd!). Module resolution from backend/ must still find vitest in the root node_modules, and `cd backend && npm run typecheck` must still pass. If CI or any script runs vitest from inside backend/ via `npx vitest`, make sure it still resolves to the root install (or adjust the invocation minimally), and prove it.
- Run `cd backend && npm uninstall vitest` in YOUR worktree after removing the hardlinked backend/node_modules copy and doing a clean `npm ci` there (so you don't mutate shared files). Keep the lockfile diff to vitest and its now-unused transitive deps only. Another agent is concurrently bumping express-rate-limit in backend/package.json (#882) — avoid any other changes to those files.
- Evidence: the backend test files are collected by the root unit project before and after; backend typecheck passes; a backend test file still runs green via the root command (`npx vitest run --project unit backend/tests/security.test.ts` or similar); Docker/production install unaffected (vitest was a devDependency).
- Use "Closes #767" only if both acceptance boxes are satisfied (no orphaned install; linked from #709 — the PR can say "Refs #709").
```

## What Claude Code Did

- Files modified: `backend/package.json`, `backend/package-lock.json` (`npm uninstall vitest`), `docs/ops/ci.md`.
- Files created: `prompts/2026-12-07-remove-backend-vitest.md`.
- Tests passed: yes.
  - Root `unit` collection: 274 files, 71 under `backend/`, identical lists before and after.
  - `npx vitest run --project unit backend/`: 58 passed, 13 skipped (the `*.db.test.ts` files) of 71; 532 tests passed, 91 skipped — same before and after.
  - `db-check` step, run from `backend/` against a disposable local Postgres 16 `brightboost_test`: Vitest 4.0.16 (backend install) before, Vitest 3.2.4 (root install) after; 13/13 files and 91/91 tests passed both times.
  - `cd backend && npm run typecheck`: exit 0 before and after; `vitest` types now resolve to the root install.
- Build clean: yes (`cd backend && npm run build:railway`, the `Dockerfile.backend` build path, exit 0).

## What Worked

- Reading the Vitest source first: the root runner resolves `vitest` imports in test files to its own copy, so the backend install was never used by `build-and-test`. It was used only by `db-check` and by backend `tsc` for types.
- Comparing the lockfiles as JSON instead of reading the text diff: 83 dev-only entries removed, nothing added, and the non-dev package set unchanged.

## What Needed Editing

- Nothing in code. `db-check` changes Vitest major version (4 to 3) as a side effect, so the database suites had to be run under both versions on a real Postgres to show the change is safe.

## Lessons

- On Vitest 3.2.4, `db-check` logs "The CJS build of Vite's Node API is deprecated" because `backend/` loads its config as CommonJS. Renaming the config to `vitest.config.mts` silences it, but `eslint.config.js` only matches `**/*.{ts,tsx}`, so the renamed file would no longer be linted. Kept the `.ts` name.
- In this repo, `npx <bin>` inside `backend/` walks up to the root `node_modules/.bin`. Removing a duplicate devDependency keeps the command working, but its version changes to the root's version. Check every `cd backend && npx …` step when removing one.

## Rating

4/5
