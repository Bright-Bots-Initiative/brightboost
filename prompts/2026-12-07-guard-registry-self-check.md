# Make the guard registry self-checking (W-16)

**Author:** jgoetzmann (with Claude Code)
**Date:** 2026-12-07
**Sprint:** n/a
**Pod:** Build

## Intent

Close #783: turn the W-16 checklist at the foot of `docs/ops/guards.md` into an
executable guard wired like the other #740 guards, and keep the required-check
names in `docs/ops/branch-protection.md` and `docs/ops/ci.md` consistent.

## Prompt

```
Fix GitHub issue #783 "ci(guard): make the guard registry self-checking (enforce W-16)"
in Bright-Bots-Initiative/brightboost and open a draft PR. First read and follow the
shared brief exactly. Branch: claude/issue-783-guard-registry-self-check. Your
verify-parity step ID is CI-31 (reserved for you).

Issue specifics:
- Read the whole issue (it has a detailed proposal and falsification plan) and
  docs/ops/guards.md (registry + the W-16 checklist at its foot: every path matching
  scripts/verify-*.{sh,mjs} + scripts/check-*.sh is either a table row or a justified
  omission). Wire the new guard the same way other #740 guards are wired: a script
  (e.g. scripts/verify-guard-registry.mjs), an npm script, a step in the required
  `build-and-test` job in .github/workflows/ci-cd.yml, an entry in
  scripts/ci-required-steps.json, a verify-parity.mjs step CI-31 (+ EXPECTED_STEP_IDS
  in scripts/__tests__/verify-parity.test.ts, order-sensitive), and its own row in
  docs/ops/guards.md. Follow the exit-code contract (0 healthy, 1 findings with named
  codes, 2 internal/usage error) and offer --json if sibling guards do.
- Known gap TODAY (found in a review an hour ago): #964 added
  scripts/verify-built-routes.mjs to main with no registry row. So the guard will be
  RED on day one — good: record that as your RED evidence on the real tree, then add a
  correct row for verify-built-routes.mjs (read the script and how it's run — npm
  script/workflow — to fill Runner/teeth columns truthfully; if its teeth were never
  proven, say so in the row rather than invent).
- Also consider the reverse direction (a table row naming a file that no longer
  exists) — open PR #972 deletes scripts/check-todos.sh and turns its row into a dated
  note at guards.md:8. Make your parser robust to both states (before and after #972
  merges) and avoid editing the check-todos row so the PRs don't conflict.
- Two-phase falsification per the issue and docs/agents/rules/10-testing.md: unit
  tests in scripts/__tests__ with mkdtemp fixtures (healthy fixture → exit 0 + empty
  findings; unregistered script → exit 1 with the specific finding code naming the
  path; stale row (if you implement it) → its code; malformed registry → exit 2). No
  snapshot tests. Run `npm run agent:check`, `npm run docs:check`, verify-parity tests,
  and the CI step-presence guard (scripts/verify-ci-step-presence.sh) locally.
- Another agent concurrently adds CI-32 (#908 bundle budgets) to the same wiring
  files; keep your hunks minimal and localized.
```

## What Claude Code Did

- Files created: `scripts/verify-guard-registry.mjs`,
  `scripts/__tests__/verify-guard-registry.test.ts`, this log.
- Files modified: `package.json` (`verify:guard-registry`),
  `.github/workflows/ci-cd.yml` (Verify guard registry step),
  `scripts/ci-required-steps.json`, `scripts/verify-parity.mjs` (CI-31),
  `scripts/__tests__/verify-parity.test.ts`, `docs/ops/guards.md` (rows for
  `verify-built-routes.mjs` and `verify-guard-registry.mjs`, W-16 enforcement note),
  `docs/agents/rules/60-verification.md`.
- RED on the real tree before the rows existed: exit 1,
  `GR-001 scripts/verify-built-routes.mjs` (the #964 gap). GREEN after the row: exit 0.
- Manual falsification on the real tree: stub `scripts/check-nothing.sh` → exit 1
  `GR-001`; removed → exit 0. Row for `scripts/verify-does-not-exist.sh` → exit 1
  `GR-002`; removed → exit 0. Pre-#762 snippet contexts → exit 1 `GR-003`; restored → exit 0.
- Tests passed: yes — 24 new unit tests; verify-parity (34), step-presence (12),
  `agent:check`, `docs:check`, `verify-ci-step-presence.sh`, lint, typecheck.
- Build clean: not run (no build inputs changed).

## What Worked

Building every fixture in `mkdtemp` and passing `--root` kept the checkout untouched,
and copying the real docs into a fixture proved the real registry healthy and breakable
without editing it.

## What Needed Editing

`docs/ops/ci.md` holds two tables headed `Check` under the same heading; the parser
had to select the one with a "Red blocks merge" column.

A review round then found that the code-fence fixture could never parse as a table, so a
fence-skipping mutation stayed green. It was replaced by a full fenced table, which that
mutation now fails. The same round added handling for HTML comments, runs through a
symlink, `No` values in "Red blocks merge", the drifted file in `GR-003`, and an
empty-registry test. Each new behavior's test failed before its fix.

## Lessons

Pin which table carries a claim by its columns, not by its position or heading alone.

## Rating

4/5
