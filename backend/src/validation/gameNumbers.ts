import {
  STEM_SET_1_IDS,
  STEM_SET_2_IDS,
  STEM_SET_3_IDS,
} from "@brightboost/greatwork-engine/dist/progression/stemSetIds";
import { ADVANCED_ACTIVITIES } from "@brightboost/greatwork-engine/dist/progression/advanced";

const catalog = new Set<string>([
  ...STEM_SET_1_IDS,
  ...STEM_SET_2_IDS,
  ...STEM_SET_3_IDS,
  ...ADVANCED_ACTIVITIES.map((a) => a.activityId),
]);
type Numbers = {
  gameKey?: string;
  score?: number;
  total?: number;
  streakMax?: number;
  roundsCompleted?: number;
};
// The activity chain and alias match have already been checked. Preserve the
// dedicated saved-machine and field-report proofs and legacy quiz semantics.
export function validActivityResult(
  id: string,
  key: string | undefined,
  result?: Numbers,
) {
  if (!catalog.has(id)) return true;
  if (
    key === "great_work" ||
    key === "reedlight_expedition" ||
    key === "lantern_grove" ||
    key === "lupas_lagoon"
  )
    return true;
  if (!key || !result?.gameKey) return false;
  return validGameNumbers(key, result);
}

// Zod enforces integer/nonnegative fields. Do not apply a single score <= total
// rule: some activities count rounds in total but award combo points.
export function validGameNumbers(key: string, result: Numbers) {
  const { score: s, total: t, streakMax: k, roundsCompleted: r } = result;
  if (s === undefined || t === undefined || k === undefined || r === undefined)
    return false;
  const milestone = (n: number) => s === 1 && t === 1 && k === 0 && r === n;
  switch (key) {
    case "buddy_garden_sort":
    case "bounce_buds_unity":
      return [8, 9].includes(t) && r <= t && k <= s && s <= r;
    case "sequence_drag_drop":
    case "boost_path_planner":
      return [3, 4].includes(t) && s === t && k === s && r === t;
    case "gotcha_gears_unity":
      return (
        t >= 1 &&
        t <= 8 &&
        r <= t &&
        k <= r &&
        s % 10 === 0 &&
        s <= 5 * r * (r + 1)
      );
    case "rhyme_ride_unity":
    case "rhymo_rhyme_rocket": {
      // A showdown may begin after five correct choices or six rounds.
      const showdowns = Math.min(3, Math.floor(r / 5));
      const decisions = r + 5 * showdowns;
      return (
        r <= 18 &&
        t === (r || 18) &&
        k <= decisions &&
        s % 5 === 0 &&
        s <= 5 * decisions * (decisions + 1) + 10 * showdowns
      );
    }
    case "tank_trek":
      return r <= 10 && t === 3 * r && s <= t && k === r;
    case "quantum_quest":
      return t === 18 && s <= t && k <= s && r <= 3;
    case "maze_maps":
      return t === 140 && s <= t && k <= 6 && r === 3;
    case "move_measure":
      return t === 40 && s <= 40 && k === 0 && r === 3;
    case "sky_shield":
      return (
        // Pattern misses add a 20-point opportunity, never earned points.
        ((r >= 22 && t === 285 + 20 * (r - 22) && s <= 285 && k <= 22) ||
          (r >= 26 && t === 370 + 20 * (r - 26) && s <= 370 && k <= 26)) &&
        s % 5 === 0 &&
        s <= t &&
        k <= r
      );
    case "fast_lane":
      return r === 21 && t === 15 * r && s % 5 === 0 && s <= t && k <= r;
    case "qualify_tune_race":
      return t === 10 && s <= 10 && r === 2 && k === 1;
    case "echo_avenue":
      return t === 6 && s <= 6 && k === 0 && r <= 1000;
    case "track_maker":
      return t === 6 && s <= 6 && k <= r && r <= 1000;
    case "biome_buddy":
    case "waterworks":
      return milestone(1);
    case "biotrail":
      return milestone(3) || milestone(4);
    case "sparbots":
      return milestone(4);
    case "qubit_cove":
      return s === 3 && t === 3 && r === 3 && k === 0;
    default:
      return false;
  }
}
