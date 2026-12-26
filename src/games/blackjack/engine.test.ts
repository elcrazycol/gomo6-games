import { describe, expect, it } from "vitest";
import {
  createShoe,
  dealerShouldHit,
  handTotal,
  isBlackjack,
  settleRound,
  type Card,
} from "./engine";

const card = (rank: number, suit = 0): Card => ({ rank, suit: suit as Card["suit"] });

describe("blackjack engine", () => {
  it("builds a six-deck shoe of 312 cards", () => {
    const shoe = createShoe();
    expect(shoe).toHaveLength(6 * 52);
    expect(shoe.filter((c) => c.rank === 1 && c.suit === 0)).toHaveLength(6);
  });

  it("counts soft aces and downgrades them when needed", () => {
    expect(handTotal([card(1), card(6)])).toBe(17);
    expect(handTotal([card(1), card(1), card(9)])).toBe(21);
    expect(handTotal([card(10), card(1)])).toBe(21);
    expect(handTotal([card(10), card(9), card(1)])).toBe(20);
    expect(handTotal([card(10), card(10), card(5)])).toBe(25);
  });

  it("detects natural blackjack only on two cards", () => {
    expect(isBlackjack([card(1), card(13)])).toBe(true);
    expect(isBlackjack([card(7), card(7), card(7)])).toBe(false);
    expect(isBlackjack([card(10), card(9)])).toBe(false);
  });

  it("dealer hits below 17 and stands on soft 17", () => {
    expect(dealerShouldHit([card(10), card(6)])).toBe(true);
    expect(dealerShouldHit([card(1), card(6)])).toBe(false);
    expect(dealerShouldHit([card(10), card(7)])).toBe(false);
  });

  it("settles wins, losses, pushes and natural blackjack", () => {
    expect(settleRound([card(10), card(9)], [card(10), card(8)], 10)).toEqual({
      result: "win",
      payout: 20,
      profit: 10,
    });
    expect(settleRound([card(10), card(8)], [card(10), card(8)], 10)).toEqual({
      result: "push",
      payout: 10,
      profit: 0,
    });
    expect(settleRound([card(10), card(10), card(2)], [card(10), card(8)], 10)).toEqual({
      result: "bust",
      payout: 0,
      profit: -10,
    });
    expect(settleRound([card(10), card(8)], [card(10), card(10)], 10)).toEqual({
      result: "lose",
      payout: 0,
      profit: -10,
    });
    expect(settleRound([card(10), card(8)], [card(10), card(6), card(8)], 10)).toEqual({
      result: "win",
      payout: 20,
      profit: 10,
    });
    expect(settleRound([card(1), card(13)], [card(10), card(9)], 10)).toEqual({
      result: "blackjack",
      payout: 20,
      profit: 10,
    });
    expect(settleRound([card(1), card(13)], [card(1), card(12)], 10)).toEqual({
      result: "push",
      payout: 10,
      profit: 0,
    });
    expect(settleRound([card(10), card(9)], [card(1), card(13)], 10)).toEqual({
      result: "lose",
      payout: 0,
      profit: -10,
    });
  });

  it("player natural beats a dealer three-card 21", () => {
    expect(settleRound([card(1), card(13)], [card(7), card(7), card(7)], 10)).toEqual({
      result: "blackjack",
      payout: 20,
      profit: 10,
    });
  });
});
