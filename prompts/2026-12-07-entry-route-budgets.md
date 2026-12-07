# Compressed entry and lazy-chunk budgets

**Author:** jgoetzmann (with Claude Code)
**Date:** 2026-12-07
**Tickets:** #908

## Intent

Give the shared bundle check (#816) explicit compressed budgets for the first
page load, separate from the 400 MiB deployment footprint, so local CI-17 and the
Bundle Size Check workflow fail on an entry regression that optional Unity or
media growth cannot hide.

## Prompt

```
Fix GitHub issue #908 "[Audit OPS-03] Define compressed entry/route budgets
separately from deployment footprint" and open a draft PR.

- #816 (closed) already made scripts/check-bundle-size.js ESM and kept the 400 MB
  deployment-footprint gate; its header says compressed entry/route budgets are
  #908's job. Reuse that script/guard; do not duplicate it.
- Implement one module-compatible implementation, used by both local verify and
  the CI workflow, that (a) keeps the total deployment-footprint budget, and
  (b) adds explicit gzip (or brotli — pick one, document it) budgets for the entry
  chunk(s) referenced by dist/index.html and for the largest route/lazy chunk,
  computed from the Vite build output. Legacy/optional assets (Unity WASM/data
  under public/, large media) must be excluded from entry budgets and must not be
  able to mask an entry regression. Pick budgets from the real current build with
  sensible headroom (~10-20%) and record the measured baseline in the PR.
- Tests (scripts/__tests__/, fixtures in mkdtemp only, never the real dist/):
  healthy fixture passes; an oversized entry chunk fails with a named budget
  violation even when total output is far below 400 MB; growing an
  optional/legacy asset does not hide an entry regression; missing/unparseable
  index.html is an explicit error, not a pass. Assert the specific violation, not
  just exit code.
- Run a real `npm run build` once to measure and run the check against it. Same
  command locally and in CI → same result.
```

## What Claude Code Did

- Files modified: `scripts/check-bundle-size.js`,
  `scripts/__tests__/bundleSize.test.ts`, `docs/ops/ci.md`; this log.
- Added gzip level 9 budgets to the existing script: entry (every local script,
  module preload and stylesheet `dist/index.html` loads, summed) 100 KiB, and
  each other JS/CSS chunk beside the entry module 140 KiB. Every budget is
  reported independently; `index.html` problems exit 2 with `BUNDLE_ENTRY_ERROR`.
- Real production build (Node 22): footprint 158,601,135 bytes; entry 90,661
  gzip bytes (`index` JS 17,716, `vendor` JS 45,407, `index` CSS 27,538); largest
  lazy chunk `i18n` 126,645 gzip bytes. `npm run verify -- --skip-install --only CI-17`
  passed.
- Tests passed: yes — 6 new cases failed on main first (an oversized entry and a
  missing `index.html` both exited 0), then 10/10 green. Three code mutations
  (comment stripping, footprint short-circuit, entry files counted as chunks)
  each turned a named test red.
- Build clean: yes; lint, typecheck, `docs:check` and `agent:check` clean.

## What Worked

Extending the #816 script kept one executable for CI-17 and the workflow, so no
new parity step, workflow edit or guard-registry row was needed.

## What Needed Editing

The #816 footprint fixtures had no real `index.html`; they now build a small
healthy app and pad with a legacy file to reach the exact 400 MiB boundary.

## Lessons

Measure from the built artifacts, not the source graph, when the claim is about
what the deployment serves; the #906 build-time route budgets cover the graph.

## Rating

4/5
