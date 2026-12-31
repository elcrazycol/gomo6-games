import { describe, expect, it } from "vitest";
import {
  CRASH_GROWTH_TAU_SECONDS,
  MAX_CRASH_MULTIPLIER,
  crashChance,
  crashMultiplierAt,
  crashPayout,
  crashPoint,
  crashTimeMs,
} from "./engine";

describe("crash engine", () => {
  it("generates the inverse-CDF crash point with a 1.00 floor and cap", () => {
    const rtp = 0.98;
    // 2% instant crash at 1.00: rtp / (1 - 0) = 0.98 -> floor 1.00.
    expect(crashPoint(rtp, () => 0)).toBe(1);
    expect(crashPoint(rtp, () => 0.5)).toBeCloseTo(1.96, 12);
    expect(crashPoint(rtp, () => 0.9)).toBeCloseTo(9.8, 12);
    expect(crashPoint(rtp, () => 1)).toBe(MAX_CRASH_MULTIPLIER);
    expect(crashPoint(rtp, () => 0.9999)).toBe(MAX_CRASH_MULTIPLIER);
  });

  it("matches P(crash >= target) = rtp / target", () => {
    const rtp = 0.98;
    // Threshold rng for target m is 1 - rtp/m.
    for (const target of [1.5, 2, 5, 10, 50]) {
      const threshold = 1 - rtp / target;
      expect(crashPoint(rtp, () => threshold + 1e-9)).toBeGreaterThanOrEqual(target);
      expect(crashPoint(rtp, () => threshold - 1e-9)).toBeLessThan(target);
      expect(crashChance(target, rtp)).toBeCloseTo(rtp / target, 12);
    }
    expect(crashChance(1, rtp)).toBe(1);
    expect(crashChance(0, rtp)).toBe(0);
  });

  it("grows the multiplier exponentially over time", () => {
    expect(crashMultiplierAt(0)).toBe(1);
    expect(crashMultiplierAt(-100)).toBe(1);
    const tauMs = CRASH_GROWTH_TAU_SECONDS * 1000;
    expect(crashMultiplierAt(tauMs)).toBe(2.71);
    expect(crashMultiplierAt(1000)).toBe(1.49);
    expect(crashMultiplierAt(5000)).toBe(7.38);
    expect(crashMultiplierAt(100000)).toBe(MAX_CRASH_MULTIPLIER);
  });

  it("schedules flight time from the crash point", () => {
    expect(crashTimeMs(1)).toBe(0);
    expect(crashTimeMs(2)).toBeCloseTo(Math.log(2) * 2500, 10);
    expect(crashTimeMs(1.96)).toBeCloseTo(Math.log(1.96) * 2500, 10);
    expect(crashTimeMs(MAX_CRASH_MULTIPLIER)).toBeCloseTo(
      Math.log(MAX_CRASH_MULTIPLIER) * 2500,
      8,
    );
  });

  it("pays stake x multiplier floored and preserves ~98% RTP at a fixed target", () => {
    expect(crashPayout(10, 1)).toBe(10);
    expect(crashPayout(10, 1.49)).toBe(14);
    expect(crashPayout(10, 2.5)).toBe(25);
    expect(crashPayout(25, 1.82)).toBe(45);
    expect(crashPayout(0, 5)).toBe(0);
    expect(crashPayout(10, 0)).toBe(0);
    // Fixed x2 target on 100 drops: 49% chance to win 200 -> EV 98.
    expect(crashChance(2, 0.98) * crashPayout(100, 2)).toBeCloseTo(98, 10);
  });
});
