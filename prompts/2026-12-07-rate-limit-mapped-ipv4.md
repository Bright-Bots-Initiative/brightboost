# Separate rate-limit buckets for IPv4-mapped clients (#882)

**Author:** jgoetzmann (with Claude Code)
**Date:** 2026-12-07
**Sprint:** Audit remediation (tracker #870)
**Pod:** Build

## Intent

Close audit finding DEP-02 (#882): express-rate-limit 8.2.1 keyed every IPv4-mapped IPv6 client (`::ffff:a.b.c.d`) as `::/56`, so unrelated clients shared one rate-limit bucket. Reproduce it against the shipped limiters, upgrade to an unaffected release, and prove every supported address form gets its own bucket.

## Prompt

```
Fix GitHub issue #882 "[Audit DEP-02] Prevent mapped IPv4 clients sharing a rate-limit bucket" in Bright-Bots-Initiative/brightboost and open a draft PR. First read and follow the shared brief (a session-local fix brief, not in the repo) exactly (setup, rules, verification, commit trailers, PR format, report format). Branch: claude/issue-882-rate-limit-mapped-ipv4.

Issue specifics:
- backend/package.json pins express-rate-limit ^8.2.1 (lock 8.2.1). Advisory GHSA-46wh-pxpv-q5gq: 8.2.1 maps distinct IPv4-mapped IPv6 addresses (e.g. ::ffff:203.0.113.1 and ::ffff:203.0.113.2) into one ::/56 bucket. Check `npm view express-rate-limit versions --json` and the changelog; upgrade to an unaffected release (>= 8.2.2, prefer latest 8.x) and check `npm audit --omit=dev` in backend for the transitive findings the issue mentions.
- Read backend/src/utils/security.ts and backend/src/server.ts: identify every limiter, any custom keyGenerator (classroom/per-child keys landed in #917), and `trust proxy` config. Make sure custom key generators also normalise mapped IPv4 safely (use the library's `ipKeyGenerator` helper where the default is not used).
- RED first: a unit test (Vitest, colocated with existing backend security tests, e.g. backend/tests/security.test.ts or a new file next to security.ts) that shows two different IPv4-mapped clients share a key/bucket on 8.2.1. Then GREEN after the upgrade: distinct mapped-IPv4 clients, distinct plain IPv4 clients get separate buckets; same client maps to the same key; true IPv6 subnet behaviour stays as documented. Don't log or persist real IP addresses.
- Another agent is concurrently removing the unused `vitest` devDependency from backend/package.json (#767). Keep your backend/package.json + backend/package-lock.json change limited to express-rate-limit and its own deps (`npm install express-rate-limit@<ver>` in backend only), so the two PRs merge cleanly.
- Hosting facts (which address form Railway forwards) can't be verified from here — say so in the PR rather than guess.
```

## What Claude Code Did

- Files created/modified:
  - `backend/package.json`, `backend/package-lock.json` — express-rate-limit `^8.2.1` → `^8.7.5` (lock: ip-address 10.0.1 → 10.7.7; adds nested debug 4.4.3 and ms 2.1.3)
  - `backend/src/utils/rateLimitAddressKeys.test.ts` — new: `ipKeyGenerator` key properties; every address-keyed limiter in `security.ts` through Express with `trust proxy` 1 (separate budgets per client, one budget per client across plain and mapped forms); a login-budget exhaustion case
  - `prompts/2026-12-07-rate-limit-mapped-ipv4.md` — this log
- No source change: the only custom key generator that sees an address (`classLoginAccountKey`) already calls `ipKeyGenerator`; the others key by cohort code, learner or account.
- Tests passed: yes
  - RED on 8.2.1: 31 failed / 21 passed (52) — every case involving an IPv4-mapped address; plain IPv4 and IPv6 pass
  - 8.2.2 (checked, not shipped): 20 failed / 32 passed — every case involving the hexadecimal mapped form (`::ffff:cb00:7101`), still keyed `::/56`
  - Sabotage (`classLoginAccountKey` on the raw `req.ip` string): 1 failed / 51 passed — its single-budget case
  - GREEN on 8.7.5: 52 passed (52)
  - Backend suite in the unit project: 59 files passed, 13 skipped (`*.db.test.ts`, need Postgres); 584 tests passed, 91 skipped
- Build clean: yes — `npm run lint`, `npm run typecheck`, `cd backend && npm run typecheck` all exit 0
- `npm audit --omit=dev` (backend): 17 → 15 findings; the express-rate-limit and ip-address findings are gone. The remaining 15 belong to other packages.

## What Worked

Asserting the `RateLimit-Remaining` counter per client pinned the property directly (a neighbour starts with the whole budget) instead of inferring it from a 429. Running the same suite against 8.2.2 showed that the minimum patched release still merges the hexadecimal mapped form, which set the version floor at 8.6.2.

## What Needed Editing

Review follow-up: the first suite could not tell `ipKeyGenerator` from the raw `req.ip` string, so a single-budget case per limiter replaced two determinism cases. The PR now records that `trust proxy` 1 is only right when one proxy sits in front of Express. The separate nginx frontend in `docs/nginx.conf` adds a second hop, and then every client shares that hop's bucket on any version.

## Lessons

Check a security backport against every textual form of the input, not only the one in the advisory.

## Rating

—
