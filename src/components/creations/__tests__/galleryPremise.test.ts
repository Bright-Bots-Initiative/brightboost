import { describe, expect, it } from "vitest";
import { groupByPremise, hasSamePremise, premiseKey } from "../galleryPremise";

// #682 — "same premise" means the same game with the same rule combo. For a
// Data Dash challenge that is (sortRule, inferRule); the plants may differ.

function dash(
  id: string,
  sortRule: string,
  inferRule: string,
  cardIds: string[] = [],
) {
  return {
    id,
    type: "data_dash_challenge",
    content: { v: 1, cardIds, sortRule, inferRule },
  };
}

function track(id: string) {
  return { id, type: "race_track", content: { v: 1, name: "Loop" } };
}

const ids = (groups: { items: { id: string }[] }[]) =>
  groups.map((g) => g.items.map((i) => i.id));

describe("premiseKey", () => {
  it("keys a Data Dash challenge by its sort rule and hidden rule", () => {
    expect(premiseKey(dash("a", "waterNeed", "growthSpeed"))).toBe(
      premiseKey(dash("b", "waterNeed", "growthSpeed")),
    );
    expect(premiseKey(dash("a", "waterNeed", "growthSpeed"))).not.toBeNull();
  });

  it("ignores the chosen plants (they are not part of the rule combo)", () => {
    expect(
      premiseKey({
        type: "data_dash_challenge",
        content: {
          sortRule: "leafType",
          inferRule: "seedType",
          cardIds: ["bean"],
        },
      }),
    ).toBe(
      premiseKey({
        type: "data_dash_challenge",
        content: {
          sortRule: "leafType",
          inferRule: "seedType",
          cardIds: ["moss"],
        },
      }),
    );
  });

  it("returns null when there is no reliable premise", () => {
    expect(premiseKey(track("t1"))).toBeNull();
    expect(premiseKey({ type: "data_dash_challenge" })).toBeNull();
    expect(
      premiseKey({ type: "data_dash_challenge", content: null }),
    ).toBeNull();
    expect(
      premiseKey({ type: "data_dash_challenge", content: ["waterNeed"] }),
    ).toBeNull();
    expect(
      premiseKey({
        type: "data_dash_challenge",
        content: { sortRule: "waterNeed" },
      }),
    ).toBeNull();
    expect(
      premiseKey({
        type: "data_dash_challenge",
        content: { sortRule: "waterNeed", inferRule: 3 },
      }),
    ).toBeNull();
  });
});

describe("groupByPremise", () => {
  it("groups challenges with the same rule combo into one group", () => {
    const groups = groupByPremise([
      dash("a", "waterNeed", "growthSpeed"),
      dash("b", "waterNeed", "growthSpeed"),
      dash("c", "waterNeed", "growthSpeed"),
    ]);
    expect(ids(groups)).toEqual([["a", "b", "c"]]);
  });

  it("does not group challenges whose rules differ", () => {
    const groups = groupByPremise([
      dash("a", "waterNeed", "growthSpeed"),
      dash("b", "waterNeed", "seedType"), // same sort rule, different hidden rule
      dash("c", "leafType", "growthSpeed"), // different sort rule
    ]);
    expect(ids(groups)).toEqual([["a"], ["b"], ["c"]]);
  });

  it("keeps the original order: each group sits where its first item was", () => {
    const groups = groupByPremise([
      dash("a", "waterNeed", "growthSpeed"),
      track("t1"),
      dash("b", "leafType", "seedType"),
      dash("c", "waterNeed", "growthSpeed"),
      dash("d", "leafType", "seedType"),
    ]);
    expect(ids(groups)).toEqual([["a", "c"], ["t1"], ["b", "d"]]);
  });

  it("leaves single items and premise-less items unchanged, one per group", () => {
    const input = [
      dash("a", "waterNeed", "growthSpeed"),
      track("t1"),
      track("t2"),
      { id: "x", type: "data_dash_challenge" },
    ];
    const groups = groupByPremise(input);
    expect(ids(groups)).toEqual([["a"], ["t1"], ["t2"], ["x"]]);
    expect(groups.map((g) => g.items[0])).toEqual(input);
    expect(new Set(groups.map((g) => g.key)).size).toBe(groups.length);
  });

  it("returns an empty list for an empty gallery", () => {
    expect(groupByPremise([])).toEqual([]);
  });
});

describe("hasSamePremise", () => {
  const gallery = [track("t1"), dash("a", "waterNeed", "growthSpeed")];

  it("is true when the group already has the same rule combo", () => {
    expect(
      hasSamePremise(gallery, {
        type: "data_dash_challenge",
        content: { sortRule: "waterNeed", inferRule: "growthSpeed" },
      }),
    ).toBe(true);
  });

  it("is false for a different rule combo or a premise-less draft", () => {
    expect(
      hasSamePremise(gallery, {
        type: "data_dash_challenge",
        content: { sortRule: "waterNeed", inferRule: "seedType" },
      }),
    ).toBe(false);
    expect(hasSamePremise(gallery, track("t2"))).toBe(false);
    expect(hasSamePremise([], dash("z", "waterNeed", "growthSpeed"))).toBe(
      false,
    );
  });
});
