# Gallery: group same-premise challenges and nudge at create time (#682)

**Author:** jgoetzmann (with Claude Code)
**Date:** 2026-12-07
**Sprint:** n/a
**Pod:** Experience

## Intent

Keep a class group gallery easy to scan when several kids make Data Dash challenges with the same rules, and give a gentle, never-blocking nudge at create time when the chosen group already has one with the same rule combo.

## Prompt

```
Fix GitHub issue #682 "gallery polish: discourage duplicate-premise challenges (differentiate, group, or prompt at create time)" in Bright-Bots-Initiative/brightboost and open a draft PR. First read and follow the shared brief at <shared fix brief> exactly (also load docs/agents/skills/i18n-strings/SKILL.md). Branch: claude/issue-682-gallery-duplicate-premise.

Issue specifics:
- Problem: several near-identical challenges (same game + same rule/premise combo, e.g. three Data Dash games with identical rules) clutter a class group gallery. Galleries are class-scoped with a class picker (src/pages/StudentGallery.tsx ~47-60). Find how challenges/creations are modelled and created (the challenge "create" flow, the creation's game key + rule/premise fields, the gallery card component, the API that lists gallery items). Understand what "premise" concretely is in the data (which fields make two challenges "the same"). If there's no reliable premise signal in the data, STOP and report rather than guess.
- Acceptance (both): (1) a group gallery with several same-premise challenges is visually navigable — e.g. group same-premise challenges into one card/stack with a count ("3 like this") that expands, or show the distinguishing rule on each card; (2) any create-time nudge is encouraging, K–2-appropriate, NEVER blocking ("Someone made one like this — want to try a different rule, or remix theirs?"). Implement the smallest version that satisfies both; prefer client-side grouping over new backend endpoints if the gallery data already contains the premise fields. Remix (#673) may not exist — check before linking to it; if it doesn't, the nudge offers "try a different rule" / "make it anyway".
- K–2 bar: simple words, large touch targets (≥44px), keyboard accessible, screen-reader names (aria-expanded on the group toggle), no colour-only meaning. i18n: all copy via t() keys in en + es (vi/zh-CN English value + TODO if unsure per rules); put new keys in one new nested block to minimise conflicts with open PRs #858/#976/#977/#978 that also edit common.json.
- Tests (Vitest + Testing Library, colocated __tests__): grouping logic as a pure function (same premise grouped, different rule not grouped, ordering stable, single items unchanged); gallery renders group with count and expands; create flow shows the nudge when an identical combo exists in the selected group and still lets the child proceed (never blocks); no nudge otherwise. Add a Storybook story only if the gallery card already has stories.
```

## What Claude Code Did

- Premise = Data Dash content version `v` + `sortRule` + hidden `inferRule` (validated, structured, no free text); plants are not part of it. Other creation types have no rules and never group.
- Files created/modified:
  - `backend/src/routes/creations.ts` — gallery list now ships the projected `data_dash_challenge` content (same type-aware projection as the single read).
  - `backend/src/routes/creations.test.ts` — list test covers the Data Dash projection.
  - `src/components/creations/galleryPremise.ts` — `premiseKey`, `groupByPremise`, `findSamePremise` (pure).
  - `src/components/creations/GroupGallery.tsx` — in the kid view, same-premise cards collapse into one stacked card with a "See all N like this" toggle (`aria-expanded`, `aria-controls`, 44px). DOM order is first card, toggle, then the other cards. The adult view keeps every card separate.
  - `src/pages/CreateChallenge.tsx` — author-aware nudge ("You already made a game with these rules!" for the child's own, "Your group already has a game with these rules!" for a classmate's) with "Try a different rule" and "Make it anyway"; sharing is never blocked.
  - `src/locales/{en,es,vi,zh-CN}/common.json` — new `galleryLikeThis` block (vi / zh-CN carry the English value).
  - Tests: `src/components/creations/__tests__/galleryPremise.test.ts`, `src/components/creations/__tests__/GroupGallery.likeThis.test.tsx`, `src/pages/__tests__/CreateChallenge.likeThis.test.tsx`.
- Tests passed: yes — new tests failed on `main` first (missing module, no toggle, no nudge, no Data Dash content in the list), then passed. Full unit suite: see PR.
- Build clean: lint, frontend typecheck, backend typecheck clean.

## What Worked

The premise was already stored and validated per creation; exposing it through the existing read projection kept the change small and client-side.

## What Needed Editing

Review found: Data Dash challenges are never shared today (#979), so the only reachable match was the child's own draft and the group copy was false. The copy is now author-aware. The expanded group panel sat above its toggle, so Tab skipped the opened cards; the DOM order is now fixed. The adult view no longer collapses cards. Tests were added for group switching and unsolvable drafts, and the premise key now includes `v`. vi / zh-CN strings still need a translator pass.

## Lessons

Never show the hidden rule on a card: it would spoil the challenge. Grouping conveys "same rules" without revealing them.

## Rating

n/a
