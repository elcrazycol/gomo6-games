import { describe, expect, it } from "vitest";
import {
  LIMBO_TARGETS,
  limboChance,
  limboPayout,
  limboRoll,
  limboTargetPayout,
  limboWin,
} from "./engine";

describe("limbo engine", () => {
  it("exposes preset targets in ascending order", () => {
    expect([...LIMBO_TARGETS]).toEqual([1.5, 2, 3, 5, 10, 25, 50, 100]);
    expect([...LIMBO_TARGETS]).toEqual([...LIMBO_TARGETS].sort((a, b) => a - b));
  });

  it("computes RTP-adjusted win chance", () => {
    expect(limboChance(2, 0.98)).toBeCloseTo(0.49, 12);
    expect(limboChance(5, 0.98)).toBeCloseTo(0.196, 12);
    expect(limboChance(100, 0.98)).toBeCloseTo(0.0098, 12);
    expect(limboChance(0.5, 0.98)).toBe(1);
    expect(limboChance(0, 0.98)).toBe(0);
  });

  it("rolls with the inverse-CDF formula so win chance matches the RTP", () => {
    const rtp = 0.98;
    expect(limboRoll(rtp, () => 0)).toBeCloseTo(0.98, 12);
    expect(limboRoll(rtp, () => 0.5)).toBeCloseTo(1.96, 12);
    expect(limboRoll(rtp, () => 0.75)).toBeCloseTo(3.92, 12);
    expect(limboRoll(rtp, () => 0.9)).toBeCloseTo(9.8, 12);

    // P(roll >= target) = rtp / target ⇔ roll target's threshold is 1 - rtp/target.
    expect(limboWin(5, limboRoll(rtp, () => 0.9))).toBe(true);
    expect(limboWin(5, limboRoll(rtp, () => 0.8))).toBe(false);
    expect(limboWin(2, limboRoll(rtp, () => 0.5))).toBe(false);
    // rng exactly 1 is clamped so the roll stays finite and never overflows.
    expect(Number.isFinite(limboRoll(rtp, () => 1))).toBe(true);
  });

  it("pays the target multiplier on a win and nothing on a loss", () => {
    expect(limboTargetPayout(10, 5)).toBe(50);
    expect(limboTargetPayout(10, 1.5)).toBe(15);
    expect(limboTargetPayout(5, 3)).toBe(15);
    expect(limboTargetPayout(0, 5)).toBe(0);

    expect(limboPayout(10, 5, 4.99)).toBe(0);
    expect(limboPayout(10, 5, 5)).toBe(50);
    expect(limboPayout(10, 5, 9.8)).toBe(50);
    expect(limboPayout(10, 2, 1.99)).toBe(0);
    expect(limboPayout(10, 2, 2.01)).toBe(20);
  });
});
