import { describe, expect, it } from "vitest";
import type { Card } from "../deck";
import { getHiLoOdds, resolveHiLoGuess } from "./engine";

const card = (rank: number, suit = 0): Card => ({ rank, suit: suit as Card["suit"] });
const current = (rank: number): Card => card(rank);

describe("hi-lo engine", () => {
  it("computes odds from the remaining shoe and includes ties in the denominator", () => {
    const deck = [card(9), card(10), card(7), card(6), card(8)];
    const odds = getHiLoOdds(deck, current(8), 1);
    expect(odds.total).toBe(5);
    expect(odds.equal).toBe(1);
    expect(odds.higher).toMatchObject({ count: 2, chance: 0.4, multiplier: 2.5 });
    expect(odds.lower).toMatchObject({ count: 2, chance: 0.4, multiplier: 2.5 });
  });

  it("applies RTP to the step multiplier", () => {
    const deck = [card(9), card(10), card(7), card(6), card(8)];
    const odds = getHiLoOdds(deck, current(8), 0.98);
    expect(odds.higher?.multiplier).toBeCloseTo(2.45, 10);
    expect(odds.lower?.multiplier).toBeCloseTo(2.45, 10);
  });

  it("hides an impossible direction (king higher / ace lower)", () => {
    const kingOdds = getHiLoOdds([card(1), card(2), card(13), card(5)], current(13), 0.98);
    expect(kingOdds.higher).toBeNull();
    expect(kingOdds.lower?.count).toBe(3);

    const aceOdds = getHiLoOdds([card(1), card(2), card(13), card(5)], current(1), 0.98);
    expect(aceOdds.lower).toBeNull();
    expect(aceOdds.higher?.count).toBe(3);
  });

  it("pays a bigger multiplier for the less likely direction", () => {
    const deck = [card(13), card(1), card(2), card(3), card(4), card(5), card(6)];
    const highCardOdds = getHiLoOdds(deck, current(12), 0.98);
    expect(highCardOdds.higher!.multiplier).toBeGreaterThan(highCardOdds.lower!.multiplier);

    const lowCardOdds = getHiLoOdds(deck, current(2), 0.98);
    expect(lowCardOdds.lower!.multiplier).toBeGreaterThan(lowCardOdds.higher!.multiplier);
  });

  it("clamps a sure-win multiplier to 1 instead of shrinking the pot", () => {
    const odds = getHiLoOdds([card(9), card(10)], current(8), 0.98);
    expect(odds.higher?.chance).toBe(1);
    expect(odds.higher?.multiplier).toBe(1);
  });

  it("resolves guesses and treats an equal rank as a tie (loss)", () => {
    expect(resolveHiLoGuess("higher", current(7), card(9))).toBe("win");
    expect(resolveHiLoGuess("lower", current(7), card(5))).toBe("win");
    expect(resolveHiLoGuess("higher", current(7), card(5))).toBe("lose");
    expect(resolveHiLoGuess("lower", current(7), card(9))).toBe("lose");
    expect(resolveHiLoGuess("higher", current(7), card(7))).toBe("tie");
    expect(resolveHiLoGuess("lower", current(7), card(7))).toBe("tie");
  });
});
