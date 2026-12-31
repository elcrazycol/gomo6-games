import { describe, expect, it } from "vitest";
import {
  MAX_PLINKO_MULTIPLIER,
  PLINKO_BUCKETS,
  PLINKO_RISKS,
  PLINKO_ROWS,
  bucketProbabilities,
  generatePlinkoPath,
  pathBucket,
  plinkoEv,
  plinkoMultiplier,
  plinkoPayout,
  rightsAfter,
} from "./engine";

describe("plinko engine", () => {
  it("builds a 12-row binomial bucket distribution", () => {
    const probabilities = bucketProbabilities();
    expect(probabilities).toHaveLength(PLINKO_BUCKETS);
    expect(probabilities.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 12);
    expect(probabilities[0]).toBeCloseTo(1 / 4096, 12);
    expect(probabilities[PLINKO_ROWS]).toBeCloseTo(1 / 4096, 12);
    expect(probabilities[6]).toBeCloseTo(924 / 4096, 12);
    for (let i = 0; i < PLINKO_BUCKETS; i++) {
      expect(probabilities[i]).toBeCloseTo(probabilities[PLINKO_BUCKETS - 1 - i], 12);
    }
  });

  it("keeps every risk table tuned to ~98% RTP and under the cap", () => {
    expect(PLINKO_RISKS).toHaveLength(3);
    for (const risk of PLINKO_RISKS) {
      expect(risk.multipliers).toHaveLength(PLINKO_BUCKETS);
      expect(Math.max(...risk.multipliers)).toBeLessThanOrEqual(MAX_PLINKO_MULTIPLIER);
      expect(Math.abs(plinkoEv(risk.key) - 0.98)).toBeLessThan(0.001);
      // Symmetric table around the center bucket.
      for (let i = 0; i < PLINKO_BUCKETS; i++) {
        expect(risk.multipliers[i]).toBe(risk.multipliers[PLINKO_BUCKETS - 1 - i]);
      }
    }
    expect(plinkoEv("low")).toBeCloseTo(0.979990234375, 9);
    expect(plinkoEv("medium")).toBeCloseTo(0.980078125, 9);
    expect(plinkoEv("high")).toBeCloseTo(0.9800537109375, 9);
  });

  it("computes multipliers and floor-rounded payouts", () => {
    expect(plinkoMultiplier("low", 6)).toBe(0.46);
    expect(plinkoMultiplier("low", 0)).toBe(8.4);
    expect(plinkoMultiplier("medium", 0)).toBe(36);
    expect(plinkoMultiplier("high", 0)).toBe(172);
    expect(plinkoMultiplier("high", 6)).toBe(0.2);
    expect(plinkoMultiplier("low", -1)).toBe(0);
    expect(plinkoMultiplier("low", PLINKO_BUCKETS)).toBe(0);

    expect(plinkoPayout(10, "low", 6)).toBe(4);
    expect(plinkoPayout(10, "low", 0)).toBe(84);
    expect(plinkoPayout(10, "medium", 0)).toBe(360);
    // Min high multiplier 0.2 on the smallest 5-drop stake still pays 1 drop.
    expect(plinkoPayout(5, "high", 6)).toBe(1);
    expect(plinkoPayout(10, "high", 0)).toBe(1720);
    expect(plinkoPayout(0, "high", 0)).toBe(0);

    // Custom RTP scales the base table.
    expect(plinkoMultiplier("low", 6, 0.49)).toBeCloseTo(0.23, 12);
    expect(plinkoPayout(10, "low", 6, 0.49)).toBe(2);
  });

  it("generates deterministic paths and maps them to buckets", () => {
    expect(generatePlinkoPath(() => 0)).toEqual(new Array(PLINKO_ROWS).fill(0));
    expect(pathBucket(generatePlinkoPath(() => 0))).toBe(0);
    expect(pathBucket(generatePlinkoPath(() => 0.999))).toBe(PLINKO_ROWS);

    let i = 0;
    const alternating = [0.9, 0.1];
    const path = generatePlinkoPath(() => alternating[i++ % 2]);
    expect(path).toEqual([1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0]);
    expect(pathBucket(path)).toBe(6);
    expect(rightsAfter(path, 0)).toBe(0);
    expect(rightsAfter(path, 1)).toBe(1);
    expect(rightsAfter(path, 2)).toBe(1);
    expect(rightsAfter(path, 12)).toBe(6);
  });
});
