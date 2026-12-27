import { describe, expect, it } from "vitest";
import {
  MAX_MINES_MULTIPLIER,
  MINES_CELLS,
  getMinesOdds,
  minesMultiplier,
  minesPayout,
  placeMines,
  survivalChance,
} from "./engine";

describe("mines engine", () => {
  it("places unique in-range mines deterministically from the rng", () => {
    expect(placeMines(3, () => 0)).toEqual([1, 2, 3]);
    expect(placeMines(5, () => 0.999999)).toEqual([0, 1, 2, 3, 4]);
    const mines = placeMines(7, () => 0.42);
    expect(mines).toHaveLength(7);
    expect(new Set(mines).size).toBe(7);
    expect(mines.every((i) => i >= 0 && i < MINES_CELLS)).toBe(true);
    expect(mines).toEqual([...mines].sort((a, b) => a - b));
  });

  it("computes exact survival probability for consecutive safe picks", () => {
    // 3 mines → 22 safe cells out of 25.
    expect(survivalChance(3, 0)).toBe(1);
    expect(survivalChance(3, 1)).toBeCloseTo(22 / 25, 12);
    expect(survivalChance(3, 2)).toBeCloseTo((22 / 25) * (21 / 24), 12);
    // Clearing all 22 safe cells: 1 / C(25, 22) = 1 / 2300.
    expect(survivalChance(3, 22)).toBeCloseTo(1 / 2300, 12);
    expect(survivalChance(3, 23)).toBe(0);
  });

  it("derives RTP-adjusted multipliers and payouts, capped at the max", () => {
    const rtp = 0.98;
    // One safe pick with 3 mines: 0.98 / (22/25) ≈ 1.1136
    expect(minesMultiplier(3, 1, rtp)).toBeCloseTo((rtp * 25) / 22, 12);
    expect(minesPayout(10, 3, 1, rtp)).toBe(11);
    // Two picks with 5 mines: 20/25 * 19/24 ≈ 0.6333 → multiplier ≈ 1.5474
    expect(minesMultiplier(5, 2, rtp)).toBeCloseTo(rtp / ((20 / 25) * (19 / 24)), 12);
    expect(minesPayout(25, 5, 2, rtp)).toBe(38);
    // Multipliers grow with each opened safe cell.
    expect(minesMultiplier(5, 3, rtp)).toBeGreaterThan(minesMultiplier(5, 2, rtp));
    // Full clear with 3 mines would be ×2254, capped at ×250.
    expect(minesMultiplier(3, 22, rtp)).toBe(MAX_MINES_MULTIPLIER);
    expect(minesPayout(50, 3, 22, rtp)).toBe(50 * MAX_MINES_MULTIPLIER);
  });

  it("exposes next-pick odds for the UI", () => {
    const odds = getMinesOdds(10, 5, 2, 0.98);
    expect(odds.safeRemaining).toBe(18);
    expect(odds.cellsRemaining).toBe(23);
    expect(odds.nextSafeChance).toBeCloseTo(18 / 23, 12);
    expect(odds.multiplier).toBeCloseTo(minesMultiplier(5, 2, 0.98), 12);
    expect(odds.payout).toBe(minesPayout(10, 5, 2, 0.98));
    expect(getMinesOdds(10, 5, 0, 0.98).multiplier).toBe(1);
  });
});
