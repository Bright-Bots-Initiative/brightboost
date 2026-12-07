# Safe post-login destinations (#909)

**Author:** jgoetzmann (with Claude Code)
**Date:** 2026-12-07
**Sprint:** 3
**Pod:** Build

## Intent

Close the open-redirect path in sign-in: `AuthContext` sent the `next` query parameter straight to `navigate`, and React Router 6.30.2 can turn `//host`, `/\host` or `/<tab>/host` into a full navigation to another origin. Evaluate the React Router 7 upgrade the audit asked for without leaving a half-migrated router.

## Prompt

```
Fix GitHub issue #909 "[Audit DEP-03] Validate post-login destinations and upgrade the affected router" in Bright-Bots-Initiative/brightboost and open a draft PR. First read and follow the shared brief at /tmp/claude-0/s/407955033756/scratchpad/fix-brief.md exactly. Branch: claude/issue-909-safe-post-login-redirect.

Issue specifics:
- src/contexts/AuthContext.tsx reads the `next` query param (around lines 217-282 on main) and passes it to `navigate` unvalidated. React Router/DOM 6.30.2 has a backslash/open-redirect advisory (GHSA-wrjc-x8rr-h8h6, fixed 7.x).
- Primary fix: a small pure helper (e.g. src/lib/safeRedirect.ts or next to AuthContext, matching repo conventions) that accepts only same-origin, app-internal paths: must start with a single "/", reject "//", "/\\", "\\", any backslash anywhere, encoded forms (%2F%2F, %5C, %2f, double-encoding), control chars/whitespace tricks, "javascript:"/scheme forms, and absolute URLs. Prefer normalising via `new URL(value, window.location.origin)` and requiring `url.origin === window.location.origin`, then returning pathname+search+hash. Optionally restrict to the role's allowed area if AuthContext already has role-based landing logic (student vs teacher) — follow existing behaviour, don't invent new routing policy. Fallback is the existing default destination.
- Search for other places that read `next`/`redirect`/`returnTo` params into navigate (git grep) and route them through the same helper if they are post-auth destinations.
- RED-GREEN: unit tests for the helper covering slash, backslash, encoded, scheme, protocol-relative, whitespace forms AND legitimate deep links (student/teacher paths with query and hash). Plus a test on the AuthContext flow if an existing test harness covers it (look under src/contexts/__tests__ or similar).
- Router upgrade: evaluate react-router-dom 7.x. Only do it in this PR if it is a dependency bump that needs no source changes beyond trivial imports, and `npm run typecheck`, `npm run test:unit` (full) and `npm run build` all pass. Otherwise do NOT upgrade; use "Refs #909" and state precisely what blocks the upgrade (list the breaking areas you found) so it can be its own PR. Do not leave a half-migrated router.
- Open PR #976 (prerender public routes) touches src/App.tsx/src/main.tsx/src/bootstrap.tsx — avoid editing those files if possible and note the overlap.
```

## What Claude Code Did

- Files created/modified:
  - `src/lib/safeRedirect.ts` (new): `safeRedirectPath(value, origin?)`
  - `src/lib/__tests__/safeRedirect.test.ts` (new): 53 cases
  - `src/contexts/AuthContext.tsx`: both post-login candidates go through the helper; the role landing page stays the fallback
  - `src/contexts/__tests__/AuthContextRedirect.test.tsx` (new): 13 cases on the real provider
- Other `next` / `redirect` / `returnTo` readers: none feed `navigate` from untrusted input (`JoinClass` compares `location.state.returnTo` to a constant; every `login()` caller passes a hard-coded path).
- Tests passed: yes. RED on main: 10 of 13 AuthContext cases failed (external targets reached `navigate`); GREEN after the fix. Mutation pass: removing the post-normalisation check, the decode passes, the backslash check or the whitespace check each fails named cases; removing the origin comparison fails none, because earlier checks already reject every off-origin input.
- Real-browser check (Chromium, synthetic `app.test` / `evil.example` origins, all traffic intercepted): on main, `//evil.example`, `/\evil.example` and `/<tab>/evil.example` left the app; with the fix all five hostile inputs land on `/teacher/dashboard`.
- Build clean: yes (see the PR for the command table).
- Router 7 evaluated, not applied: `react-router-dom@7.18.7` passed typecheck, lint, build and the unit suite with no source change, and on its own it kept the main-branch hostile inputs on the app. It was held back because open PR #976 imports `react-router-dom/server` (v7 has no such export) and because transitions become always-on: in a built-app check, browser Back to `/` kept the previous public page on screen for up to about 1.5 s, which v6 does not do.

## What Worked

Pairing a pure helper with a provider-level test, then sabotaging each guard, showed which checks carry weight. The browser run turned the audit's "external navigation not reproduced" into a recorded reproduction.

## What Needed Editing

`new URL("/.//host", origin).pathname` is `//host` on the same origin, so the normalised output has to be checked again, not only the input.

## Lessons

A green unit suite does not prove a router major is safe: the always-on transition behaviour only showed in a built-app browser check. Keep the Router 7 upgrade as its own PR, sequenced with #976.

## Rating

4/5
