import { describe, expect, it } from "vitest";
import {
  MAX_TOWER_MULTIPLIER,
  TOWER_PRESETS,
  generateTower,
  getTowerOdds,
  placeTraps,
  survivalChance,
  towerMultiplier,
  towerPayout,
  towerPreset,
} from "./engine";

describe("tower engine", () => {
  it("places unique in-range traps deterministically from the rng", () => {
    expect(placeTraps(3, 1, () => 0)).toEqual([1]);
    expect(placeTraps(3, 1, () => 0.999999)).toEqual([0]);
    expect(placeTraps(2, 1, () => 0)).toEqual([1]);
    expect(placeTraps(3, 2, () => 0)).toEqual([1, 2]);
    const traps = placeTraps(5, 3, () => 0.42);
    expect(traps).toHaveLength(3);
    expect(new Set(traps).size).toBe(3);
    expect(traps.every((i) => i >= 0 && i < 5)).toBe(true);
    expect(traps).toEqual([...traps].sort((a, b) => a - b));
  });

  it("generates a full tower matching each preset", () => {
    const easy = generateTower("easy", () => 0);
    expect(easy).toHaveLength(8);
    expect(easy.every((floor) => floor.length === 1 && floor[0] === 1)).toBe(true);

    const medium = generateTower("medium", () => 0);
    expect(medium).toHaveLength(7);
    expect(medium.every((floor) => floor.length === 1 && floor[0] === 1)).toBe(true);

    const hard = generateTower("hard", () => 0);
    expect(hard).toHaveLength(5);
    expect(hard.every((floor) => floor.join(",") === "1,2")).toBe(true);
  });

  it("computes exact survival probabilities for every preset", () => {
    // easy: 2 of 3 doors are safe.
    expect(survivalChance("easy", 0)).toBe(1);
    expect(survivalChance("easy", 1)).toBeCloseTo(2 / 3, 12);
    expect(survivalChance("easy", 2)).toBeCloseTo(4 / 9, 12);
    expect(survivalChance("easy", 8)).toBeCloseTo((2 / 3) ** 8, 12);
    expect(survivalChance("easy", 9)).toBe(0);

    // medium: 1 of 2 doors is safe.
    expect(survivalChance("medium", 1)).toBeCloseTo(1 / 2, 12);
    expect(survivalChance("medium", 7)).toBeCloseTo(1 / 128, 12);

    // hard: 1 of 3 doors is safe.
    expect(survivalChance("hard", 1)).toBeCloseTo(1 / 3, 12);
    expect(survivalChance("hard", 5)).toBeCloseTo(1 / 243, 12);
  });

  it("derives RTP-adjusted multipliers and payouts", () => {
    const rtp = 0.98;
    // easy floor 1: 0.98 / (2/3) = 1.47
    expect(towerMultiplier("easy", 1, rtp)).toBeCloseTo(1.47, 12);
    // medium floor 2: 0.98 / (1/4) = 3.92
    expect(towerMultiplier("medium", 2, rtp)).toBeCloseTo(3.92, 12);
    // hard floor 1: 0.98 / (1/3) = 2.94
    expect(towerMultiplier("hard", 1, rtp)).toBeCloseTo(2.94, 12);
    expect(towerPayout(10, "easy", 1, rtp)).toBe(14);
    expect(towerPayout(10, "medium", 1, rtp)).toBe(19);
    expect(towerPayout(10, "hard", 1, rtp)).toBe(29);
    expect(towerPayout(10, "easy", 8, rtp)).toBe(
      Math.floor(10 * 0.98 * (1.5 ** 8) + 1e-9),
    );
    expect(towerPayout(10, "hard", 5, rtp)).toBe(2381);
    expect(towerMultiplier("easy", 0, rtp)).toBe(1);
    expect(towerMultiplier("easy", 9, rtp)).toBe(0);
  });

  it("caps the multiplier at the max for oversized towers", () => {
    const huge = { ...towerPreset("hard"), floors: 6 };
    expect(towerMultiplier(huge, 6, 0.98)).toBe(MAX_TOWER_MULTIPLIER);
    expect(towerPayout(50, huge, 6, 0.98)).toBe(50 * MAX_TOWER_MULTIPLIER);
  });

  it("keeps every preset's top floor under the cap and near expected RTP", () => {
    for (const preset of TOWER_PRESETS) {
      const topChance = survivalChance(preset, preset.floors);
      const ev = topChance * towerPayout(10, preset, preset.floors, 0.98);
      expect(towerMultiplier(preset, preset.floors, 0.98)).toBeLessThanOrEqual(
        MAX_TOWER_MULTIPLIER,
      );
      // Integer payout rounding gives or takes a few drops on a 10-drop stake.
      expect(ev).toBeGreaterThan(9.5);
      expect(ev).toBeLessThanOrEqual(9.8 + 1e-9);
    }
  });

  it("exposes next-door odds for the UI", () => {
    const odds = getTowerOdds(10, "medium", 2, 0.98);
    expect(odds.floorsPassed).toBe(2);
    expect(odds.floorsTotal).toBe(7);
    expect(odds.doors).toBe(2);
    expect(odds.traps).toBe(1);
    expect(odds.safeDoors).toBe(1);
    expect(odds.nextSafeChance).toBeCloseTo(1 / 2, 12);
    expect(odds.multiplier).toBeCloseTo(3.92, 12);
    expect(odds.payout).toBe(39);
    expect(getTowerOdds(10, "easy", 0, 0.98).multiplier).toBe(1);
    expect(getTowerOdds(10, "easy", 8, 0.98).nextSafeChance).toBe(0);
  });
});
