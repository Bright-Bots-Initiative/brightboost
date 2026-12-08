> **Canonical for:** executable guard registry. Last verified against code: 2026-08-29; Chromium prerequisite coverage 2026-10-27; W-16 self-check and `verify-built-routes.mjs` row 2026-12-07.

# Executable guards

Registry of scripts that prove a property (and what actually runs them).

The #720 row was added on 2026-10-14; older rows retain their existing verification dates.

**Why the Runner column exists:** a correct guard that no workflow or npm script
invokes is a false green — that was the founding #739 finding (`verify-ci-shell-gate.sh`
sat unwired for months). A row without a real Runner is decoration.

| Guard                                        | Protects                                                                                                               | Runner                                                                                                                              | Proof                                                                                                                                                                                                                                                        | Owning issue                    |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| `scripts/verify-ci-shell-gate.sh`            | Cypress shell smoke turns red when the SPA shell is broken (healthy pass, then sabotage fail)                          | `npm run verify:ci-gate`; parity **CI-23**; `ci-cd.yml` `build-and-test` / Verify CI shell gate                                     | Occupy `:5173` then `npm run verify:ci-gate` → non-zero (`ERROR: http://localhost:5173 is already responding`). On a free port, the same command’s built-in two-phase must print healthy green then sabotage red.                                            | #677 / #740                     |
| `scripts/verify-pr-review-check.sh`          | PR Review Bot capture helper records explicit status, exit code, and diagnostics for both green and red child commands | `.github/workflows/pr-review-bot.yml` step **Verify result capture** (`bash scripts/verify-pr-review-check.sh`) — not `ci-cd.yml`   | `bash scripts/verify-pr-review-check.sh` → exit 0; stdout must show green capture `exit=0 status=success` and red capture `exit=7 status=failure` with diagnostics                                                                                           | PR review bot / #740 workstream |
| `scripts/verify-ci-step-presence.sh`         | Every `requiredSteps` manifest entry still appears as an exact job-scoped `run:` in `ci-cd.yml` (all 4 jobs)           | Parity **CI-24**; `ci-cd.yml` `build-and-test` / Verify CI step presence                                                            | Copy `ci-cd.yml`, delete one required `run:` line, `CI_STEP_PRESENCE_WORKFLOW=<copy> bash scripts/verify-ci-step-presence.sh` → non-zero naming the missing step                                                                                             | #740 / #742 / #782              |
| `scripts/verify-type-program-membership.mjs` | Type-level guards listed in `scripts/type-guard-manifest.json` are inside the root `tsc` program (G-008)               | Parity **CI-25**; `ci-cd.yml` `build-and-test` / Verify type-program membership                                                     | `node scripts/verify-type-program-membership.mjs` — built-in two-phase: sabotage phase treats an excluded path as required and must exit non-zero                                                                                                            | #740                            |
| `scripts/verify-parity.mjs`                  | Local commands mirror CI checks in CI order (pre-push / local parity gate)                                             | `npm run verify`                                                                                                                    | `npm run verify -- --only CI-06 --inject-fail CI-06` → non-zero (injected step failure)                                                                                                                                                                      | #740                            |
| `scripts/verify-parity-selfcheck.mjs`        | The parity runner itself has teeth: healthy subset green, then inject-fail turns red                                   | `npm run verify:parity-selfcheck`                                                                                                   | `npm run verify:parity-selfcheck` — fails if healthy CI-06 is red or sabotage stays green                                                                                                                                                                    | #740                            |
| `scripts/verify-storybook-empty-suite.mjs`   | An empty Storybook Vitest suite cannot report green; spaced-path skips must be announced (W-06 / W-13)                 | `npm run verify:storybook-empty-suite`; parity **CI-27**; `ci-cd.yml` `build-and-test` / Verify Storybook empty-suite guard         | `CI=1 BB_VITEST_PATH_HAS_SPACE=1 npm run verify:storybook-empty-suite` → exit 1 (W-13); or force-include with empty stories → `healthy=0` exit 1                                                                                                             | #749 / #707                     |
| `scripts/check-prisma-drift.sh`              | Root and `backend/` Prisma model/enum definitions stay in sync                                                         | Parity **CI-06**; `ci-cd.yml` `build-and-test` / Check Prisma schema drift                                                          | Edit only one schema’s model block (scratch), run `bash scripts/check-prisma-drift.sh` → exit 1; restore                                                                                                                                                     | #740                            |
| `scripts/check-todos.sh`                     | New `TODO:` / `FIXME:` lines in a PR diff are reported (failure status via `GITHUB_OUTPUT`)                            | **None today** — not referenced by any workflow or npm script (orphaned; same class as G-201)                                       | `bash scripts/check-todos.sh` (omit SHAs) → exit 1                                                                                                                                                                                                           | legacy / unowned                |
| `scripts/verify-shared-freshness.mjs`        | Source/emitted shared code identity, including declarations and progression exports                                    | `npm run verify:shared`; root `pretest`, `pretest:unit`, `predev`, `prelocal`; backend `predev` / `prestart:dev`; #720 parity setup | `scripts/__tests__/shared-freshness.test.ts`: healthy emit; changed source with preserved timestamps; corrupted/missing/extra emit; compiler failure; npm hooks refusing stale code before a synthetic entry point; all sabotage in disjoint temporary trees | #720                            |
| `scripts/verify-built-routes.mjs`            | Throttled cold routes: no page errors, no dashboard or other-game chunks, game engines load on cue; Reload recovers    | Parity **CI-30**; `ci-cd.yml` `build-and-test` / Check built routes on a constrained connection (after `npm run build`)             | **Not yet proven** — no sabotage run on record (#964 cites green runs only). Its blocked `TeacherLogin` chunk case tests the app’s recovery UI, not the guard’s teeth                                                                                        | #906 / #964                     |
| `scripts/verify-guard-registry.mjs`          | W-16 both ways (each guard script has a row or omission; no entry outlives its file) + required-check names agree      | `npm run verify:guard-registry`; parity **CI-31**; `ci-cd.yml` `build-and-test` / Verify guard registry                             | `scripts/__tests__/verify-guard-registry.test.ts`: healthy → exit 0; stub `scripts/check-nothing.sh` → `GR-001`; row for a missing file → `GR-002`; `contexts` vs `ci.md` drift → `GR-003`; malformed registry → exit 2                                      | #783                            |

## Sabotage guards never write your checkout (#801 / #815)

Three guards prove a check has teeth by breaking something. All three break a
**disposable sandbox**, never the working tree:

| Guard                                        | What it breaks                                            | Where                                                       |
| -------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------- |
| `scripts/verify-ci-shell-gate.sh`            | a `throw` in `src/main.tsx`                               | `mktemp -d` sandbox (#801)                                  |
| `scripts/verify-type-program-membership.mjs` | `src/test/__type_guard_sabotage__.ts`                     | `guard-sandbox.mjs` sandbox in `$TMPDIR` (#815)             |
| `scripts/verify-storybook-empty-suite.mjs`   | the `stories:` glob in `.storybook/main.ts` (**tracked**) | `guard-sandbox.mjs` sandbox in `.bb-guard-sandbox-*` (#815) |

The rule is structural, not restorative. `finally` blocks, `trap`s and signal
handlers do not run on `SIGKILL` — nor on the hard kill Vitest and CI issue at
timeout — so "mutate the checkout and put it back" strands damage: #815 observed
`src/test/__type_guard_sabotage__.ts` left untracked and `.storybook/main.ts`
left modified after a killed run. `scripts/lib/guard-sandbox.mjs` therefore
builds the sandbox **before** any sabotage exists, asserts where it is allowed to
be, and resolves every target through it — refusing (loud, non-zero) anything
that would land outside. Real-checkout safety does not depend on cleanup running
at all, and a failed cleanup never changes a verdict.

Where the sandbox may live is itself asserted, not assumed:

- **`$TMPDIR`** (type-program guard) — asserted **disjoint** from the repository.
- **`.bb-guard-sandbox-*` inside the checkout** (Storybook guard) — asserted
  **ignored by git** (`git check-ignore`) before anything is written into it, so
  `git status`, the index and every tracked file stay identical. It has to be
  nested: Vite serves only from its workspace root (the nearest `package.json`),
  so a `/tmp` sandbox cannot load the checkout's `node_modules` and collects zero
  stories. ESLint and the Vitest unit project ignore it too, so one stranded by a
  hard kill breaks nothing — delete it at leisure.

What a sandbox may contain is also asserted, not assumed. Each guard names the
root configuration files it needs; there is no "copy every root file" switch, and
the retired `copyRootFiles` / `excludeRootFiles` options now throw if requested:

| Guard                                        | `rootFiles` allowlist                                       | How it was determined                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verify-type-program-membership.mjs` (CI-25) | `tsconfig.json`                                             | Omit it and the sandbox program no longer reproduces the manifest files — exit 2, `sandbox program did not reproduce manifest file(s)`. Nothing else in the root is read: the root `tsconfig.json` has no `extends` and no `references`.                                                                                                                                                                                                                                                                                                                                                      |
| `verify-storybook-empty-suite.mjs` (CI-27)   | `vite.config.ts`, `vitest.config.ts`, `vitest.workspace.ts` | Measured by removal, one at a time, with a real Storybook Vitest run each. Missing them gives `failed to load config from …/vite.config.ts`, `Workspace config file … references a non-existing file` and `No projects matched the filter "storybook"`. `postcss.config.js`, `tailwind.config.ts` and `tsconfig.json` were measured and are **not** required (15 tests collected and passing without them — this sandbox is nested, and PostCSS/esbuild search upward into the checkout). `package.json` is excluded on purpose: one of its own would make the sandbox Vite's workspace root. |

`.git`, `.env*`, `.npmrc`, lockfiles, private-key material and every unnamed root
file — tracked or untracked — are never copied, and a hard deny list
(`FORBIDDEN_ROOT_FILES`) refuses them even if a future allowlist names one. Every
rule in that list is case-insensitive, because NTFS and the default macOS
filesystem are not: a case-sensitive `.git` rule was bypassable by asking for
`.GIT`, which is the same file there. This
matters most for a **linked worktree**, where `.git` is a regular `gitdir:` file:
copying it made the sandbox a second working tree for the real repository (the
repository-selection class of #787), and the sandbox is explicitly allowed to
outlive a `SIGKILL`. An allowlisted file that is missing, or is not a regular
file, is a loud construction failure — a guard never runs against a partial tree,
because that is how an empty result becomes a false pass.

Targets are contained **including the final path component**. `resolve()` walks
every component from the sandbox root down and `lstat`s it (never `stat`, which
follows): a symlink, Windows junction or other reparse point anywhere on the path
is refused, an existing final component must be a regular file with one link, and
the deepest existing component must still `realpath` inside the sandbox. Stopping
at the parent directory was the #822 review finding: `cpSync` preserves a symlink
the caller had at the exact target, and the write then followed it out of the
sandbox. The write itself goes through `sandbox.write()`, which unlinks the old
entry (acting on the link, never through it) and creates the file with `wx`
(`O_CREAT|O_EXCL`) — a flag the kernel will not satisfy through a symbolic link.
That makes the **final component** unfollowable even if it is swapped after the
check; ancestor directories are checked before the write and not re-validated
atomically, so this is not a claim of resistance to a concurrent local attacker.

Regression coverage: `scripts/__tests__/guard-sandbox-isolation.test.ts` — it
inspects the two production target paths **while the sabotage is live** (via a
barrier, not a sleep) and after `SIGKILL`/`SIGTERM` at that same point, builds a
sandbox from a real disposable **linked worktree** and asserts `.git` and the
secret sentinels are absent (during sabotage and after a forced kill), and points
both exact targets at an external sentinel through a symlink that must be refused
while the sentinel stays byte-identical.

The escape-refusal matrix in that spec is grouped by the host capability each
input needs, and the group sizes are asserted exactly (`ESCAPE_GROUP_SIZES`) so
neither the matrix nor this table can drift:

| host                                      | inputs |
| ----------------------------------------- | ------ |
| base — no links available                 | 21     |
| \+ hard links (same volume, no privilege) | 22     |
| \+ symlinks (Developer Mode on Windows)   | 25     |
| both                                      | **26** |

The two symlink-target cases `it.skipIf` themselves when the host cannot create
symlinks, so they report **skipped** rather than a green test that asserted
nothing; a companion assertion fails on any non-Windows platform where symlinks
turn out to be unavailable, which keeps them exercised on the Linux runner.

Manual falsification, checkout-safety (CI-27 has no automated seam-free case —
running it end to end from inside `npm test` re-enters the Storybook Vitest
project, see the note in that spec):

```bash
# in one shell
npm run verify:storybook-empty-suite
# in another, for the whole run
while :; do git status --porcelain -- .storybook/main.ts; sleep 0.2; done
```

Pre-#815 this printed ` M .storybook/main.ts` for several seconds; it must now
print nothing at any point. The same watch over `src/test/` during
`node scripts/verify-type-program-membership.mjs` must never show
`?? src/test/__type_guard_sabotage__.ts` (that one _is_ covered automatically).

## `ci-required-steps.json` job coverage (#782)

The manifest is the whole guarantee: the guard protects exactly the commands listed there,
in exactly the job named. A job with no entries is unguarded — that was the #782 finding,
where `e2e-flows` (a required check since #774) and `build-only` had zero entries, so
deleting `npm run e2e:seed` left the guard green while the job proved nothing about a
seeded stack.

Every job defined in `.github/workflows/ci-cd.yml` now has entries. No job is exempt.

**`build-only`** — `npm run build`.
Protects the independent "does the production bundle compile" signal from being emptied out.

**`build-and-test`** — `npm run lint`, `npm run format:check`, `npm run typecheck`,
`cd backend && npm run typecheck`, `bash scripts/check-prisma-drift.sh`,
`bash scripts/verify-ci-step-presence.sh`, `node scripts/verify-type-program-membership.mjs`,
`npm run verify:guard-registry`, `npm run agent:check`, `npm run docs:check`, `npx playwright install --with-deps chromium`,
`npm test -- --watch=false`,
`npm run verify:storybook-empty-suite`, `npm run verify:ci-gate`, `npm run test:e2e:ci`,
`npm run build`, `node scripts/verify-built-routes.mjs`.
Protects the static checks, guard wiring, unit/Storybook tests, shell smoke, and the build.

**`db-check`** — `npx prisma migrate deploy`, `npx prisma generate`, `npm run test:db`.
Protects migrate/generate/connectivity as the job's actual work; the job has been green since #646.

**`e2e-flows`** — `cd backend && npm run db:generate`, `npx prisma generate`,
`npx prisma migrate deploy`, `npm run e2e:seed | tee e2e-seed-out.txt`,
`nohup npm run start:dev > "$GITHUB_WORKSPACE/backend.log" 2>&1 &`,
`nohup npm run dev > "$GITHUB_WORKSPACE/frontend.log" 2>&1 &`,
`npx wait-on "$CYPRESS_SWA_URL" "$BACKEND_ORIGIN/health" --timeout 120000`,
`npm run test:e2e:ci:flows`.
Protects both Prisma generates, the migrations, the seed, both server starts, the health
wait, and the real-flow Cypress subset — the required check cannot go green with any of
them silently deleted.

Deliberately not registered: dependency installs (`npm ci`, `cd backend && npm ci`),
`npx cypress install`, apt package installs, and `uses:` steps
(checkout, setup-node, upload-artifact). Removing a prerequisite fails the job loudly at
the next step; the manifest registers the commands whose removal would instead leave the
job green while proving less.

Chromium installation is registered under #811 because some browser guards skip
when its binary is missing. The existing parity step **CI-08** runs the same
command before tests; no new step ID is needed. The real-manifest regression
removes the installation from a temporary workflow copy and requires exit 1
naming the missing command. Exhaustive sabotage also covers this entry.

Registration is manual today: adding a job to `ci-cd.yml` with no manifest entry does **not**
fail the guard. #783 does not close that class either: its guard checks scripts against this
registry, not jobs against the manifest.

## Justified omissions (R1-01 inventory)

| Path                                       | Why not a registry row                                                      |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| `scripts/verify-ci-step-presence-core.mjs` | Library loaded by `verify-ci-step-presence.sh`; not a standalone entrypoint |

**Out of the R1-01 glob** (`scripts/verify-*.{sh,mjs}` + `scripts/check-*.sh`) and therefore not inventoried as rows: `scripts/docs-check.mjs`, `scripts/check-bundle-size.js`, `scripts/run-pr-review-check.sh` (helpers / bot plumbing).

## Conditional scope (not done)

A dead-code-tooling allowlist (e.g. for `knip` or `ts-prune`) applies only if one of those tools is adopted. **Neither is in the repo** — not done and not speculated here.

## W-16 checklist

Every path from `scripts/verify-*.{sh,mjs}` + `scripts/check-*.sh` is either a table row above or listed under justified omissions.

`npm run verify:guard-registry` (`scripts/verify-guard-registry.mjs`, #783) enforces this in both
directions: parity **CI-31** and `build-and-test` / Verify guard registry. It reads only the
registry table and the justified-omissions table, and skips tables inside code fences and HTML
comments, so prose that names a script (a dated removal note, the out-of-glob line above) counts
as neither. The same script keeps the two required-check claims consistent: it compares only the
`contexts` claims against the rows marked **Yes** under "Red blocks merge" in `ci.md`, and never
asserts `enforce_admins`. A `"contexts":[…]` array is read only when it sits on one line inside a
code fence; keep the snippet on one line.

| Code     | Finding (exit 1)                                                                                                             |
| -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GR-001` | A path matching the glob has no registry row and no justified omission                                                       |
| `GR-002` | A registry row or justified omission names a file that does not exist                                                        |
| `GR-003` | A `contexts` claim in `branch-protection.md` (API snippet or readback row) differs from the Required checks table in `ci.md` |

`GR-003` names the file that drifted: `ci.md` when both `branch-protection.md` claims agree and
neither matches the table, otherwise `branch-protection.md` once per disagreeing claim.

Exit 2 means the check could not run: a document or table is missing; a row's first cell is not
exactly one backticked repo-relative path; a "Red blocks merge" cell is not Yes or No; or the
registry table, the glob expansion, the required set or a `contexts` claim is empty. The justified
omissions table may be empty. Exit 2 is never a pass. Add or delete a guard script's
row in the same PR that adds or deletes the script; `--json` prints the findings and inventory.
