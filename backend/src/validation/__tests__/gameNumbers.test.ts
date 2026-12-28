import { expect, it } from "vitest";
import { validGameNumbers } from "../gameNumbers";
const examples: [string, number, number, number, number][] = [
  ["buddy_garden_sort", 4, 8, 2, 5],
  ["bounce_buds_unity", 9, 9, 9, 9],
  ["gotcha_gears_unity", 280, 7, 7, 7],
  ["rhymo_rhyme_rocket", 120, 18, 4, 18],
  ["rhyme_ride_unity", 200, 18, 5, 18],
  ["quantum_quest", 17, 18, 8, 3],
  ["tank_trek", 20, 21, 7, 7],
  ["move_measure", 40, 40, 0, 3],
  ["sky_shield", 255, 285, 8, 22],
  ["sky_shield", 370, 370, 26, 26],
  ["sky_shield", 265, 305, 9, 23],
  ["rhymo_rhyme_rocket", 250, 5, 10, 5],
  ["maze_maps", 130, 140, 6, 3],
  ["fast_lane", 310, 315, 20, 21],
  ["qualify_tune_race", 9, 10, 1, 2],
  ["biome_buddy", 1, 1, 0, 1],
  ["waterworks", 1, 1, 0, 1],
  ["echo_avenue", 5, 6, 0, 4],
  ["track_maker", 6, 6, 2, 7],
  ["biotrail", 1, 1, 0, 4],
  ["sparbots", 1, 1, 0, 4],
  ["qubit_cove", 3, 3, 0, 3],
  ["boost_path_planner", 3, 3, 3, 3],
  ["sequence_drag_drop", 4, 4, 4, 4],
];
it.each(examples)(
  "accepts %s units and rejects impossible results",
  (gameKey, score, total, streakMax, roundsCompleted) => {
    const result = { gameKey, score, total, streakMax, roundsCompleted };
    expect(validGameNumbers(gameKey, result)).toBe(true);
    for (const field of ["score", "total", "streakMax", "roundsCompleted"]) {
      expect(
        validGameNumbers(gameKey, { ...result, [field]: 9999 }),
        field,
      ).toBe(false);
      expect(
        validGameNumbers(gameKey, { ...result, [field]: undefined }),
        field,
      ).toBe(false);
    }
  },
);
