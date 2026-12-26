import { describe, expect, it } from "vitest";
import { getDiceOdds, resolveDiceChoice, rollDice, settleDice } from "./engine";

describe("dice engine", () => {
  it("builds RTP-adjusted multipliers from the 36 outcomes", () => {
    const odds = getDiceOdds(0.98);
    expect(odds.low.count).toBe(15);
    expect(odds.seven.count).toBe(6);
    expect(odds.high.count).toBe(15);
    expect(odds.low.chance).toBeCloseTo(15 / 36, 10);
    expect(odds.low.multiplier).toBeCloseTo((0.98 * 36) / 15, 10);
    expect(odds.seven.multiplier).toBeCloseTo((0.98 * 36) / 6, 10);
    expect(odds.high.multiplier).toBeCloseTo(odds.low.multiplier, 10);
  });

  it("rolls two dice in 1..6 from the injected rng", () => {
    const seq = [0, 0.999999, 0.5, 0.5];
    let i = 0;
    const rng = () => seq[i++ % seq.length];
    expect(rollDice(rng)).toEqual([1, 6]);
    expect(rollDice(rng)).toEqual([4, 4]);
  });

  it("resolves the three outcomes around 7", () => {
    expect(resolveDiceChoice("low", 2)).toBe(true);
    expect(resolveDiceChoice("low", 6)).toBe(true);
    expect(resolveDiceChoice("low", 7)).toBe(false);
    expect(resolveDiceChoice("seven", 7)).toBe(true);
    expect(resolveDiceChoice("seven", 8)).toBe(false);
    expect(resolveDiceChoice("high", 8)).toBe(true);
    expect(resolveDiceChoice("high", 12)).toBe(true);
    expect(resolveDiceChoice("high", 7)).toBe(false);
  });

  it("settles wins and losses with integer payouts", () => {
    expect(settleDice("seven", [3, 4], 10, 0.98)).toMatchObject({
      sum: 7,
      won: true,
      payout: 58,
      profit: 48,
    });
    expect(settleDice("low", [2, 3], 10, 0.98)).toMatchObject({
      sum: 5,
      won: true,
      payout: 23,
      profit: 13,
    });
    expect(settleDice("high", [3, 4], 10, 0.98)).toMatchObject({
      sum: 7,
      won: false,
      payout: 0,
      profit: -10,
    });
  });
});
