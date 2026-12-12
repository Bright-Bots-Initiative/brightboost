// #682 — "same premise" for the group gallery and the create-time nudge.
//
// A premise is the game plus its rule combo. Only Data Dash challenges have
// rules today: the sort rule and the hidden rule (`inferRule`). The chosen
// plants are not part of the premise, so two challenges that differ only in
// plants still count as "like this". The content version is part of it, so a
// future format never groups with an older one. Creation types without rules
// (race tracks, sound duets) have no premise and are never grouped.

export type PremiseSource = { type: string; content?: unknown };

export type PremiseGroup<T> = { key: string; items: T[] };

/** Stable key for a creation's premise, or null when it has none. */
export function premiseKey(creation: PremiseSource): string | null {
  if (creation.type !== "data_dash_challenge") return null;
  const content = creation.content;
  if (!content || typeof content !== "object" || Array.isArray(content)) {
    return null;
  }
  const { v, sortRule, inferRule } = content as Record<string, unknown>;
  if (typeof v !== "number") return null;
  if (typeof sortRule !== "string" || !sortRule) return null;
  if (typeof inferRule !== "string" || !inferRule) return null;
  return JSON.stringify([creation.type, v, sortRule, inferRule]);
}

/**
 * Group same-premise creations together, keeping the input order: each group
 * sits where its first item was, and items keep their order inside it.
 * Creations without a premise stay on their own, one per group.
 */
export function groupByPremise<T extends PremiseSource & { id: string }>(
  items: readonly T[],
): PremiseGroup<T>[] {
  const groups: PremiseGroup<T>[] = [];
  const byPremise = new Map<string, PremiseGroup<T>>();
  for (const item of items) {
    const premise = premiseKey(item);
    if (premise === null) {
      groups.push({ key: `item:${item.id}`, items: [item] });
      continue;
    }
    const group = byPremise.get(premise);
    if (group) {
      group.items.push(item);
    } else {
      const created = { key: `premise:${premise}`, items: [item] };
      byPremise.set(premise, created);
      groups.push(created);
    }
  }
  return groups;
}

/** The creations in `existing` that share the draft's premise (none if it has none). */
export function findSamePremise<T extends PremiseSource>(
  existing: readonly T[],
  draft: PremiseSource,
): T[] {
  const premise = premiseKey(draft);
  if (premise === null) return [];
  return existing.filter((c) => premiseKey(c) === premise);
}
