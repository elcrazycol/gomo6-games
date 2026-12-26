import { describe, expect, it } from "vitest";
import type { Card } from "../deck";
import {
  chooseDealerHolds,
  comparePokerHands,
  drawDealerCards,
  evaluatePokerHand,
  settlePoker,
} from "./engine";

const card = (rank: number, suit = 0): Card => ({ rank, suit: suit as Card["suit"] });

describe("poker engine", () => {
  it("evaluates every hand category", () => {
    expect(evaluatePokerHand([card(10), card(11), card(12), card(13), card(1)]).category).toBe("royal_flush");
    expect(evaluatePokerHand([card(10, 0), card(11, 1), card(12, 2), card(13, 3), card(1, 0)]).category).toBe("straight");
    expect(evaluatePokerHand([card(1), card(2), card(3), card(4), card(5)].map((c) => ({ ...c, suit: 1 as const }))).category).toBe("straight_flush");
    expect(evaluatePokerHand([card(1), card(2), card(3), card(4), card(5)]).key).toEqual([5]);
    expect(evaluatePokerHand([card(7), card(7, 1), card(7, 2), card(7, 3), card(9)]).category).toBe("four_of_a_kind");
    expect(evaluatePokerHand([card(8), card(8, 1), card(8, 2), card(2), card(2, 1)]).category).toBe("full_house");
    expect(evaluatePokerHand([card(2, 1), card(5, 1), card(9, 1), card(11, 1), card(13, 1)]).category).toBe("flush");
    expect(evaluatePokerHand([card(5, 0), card(6, 1), card(7, 2), card(8, 3), card(9, 0)]).category).toBe("straight");
    expect(evaluatePokerHand([card(4), card(4, 1), card(4, 2), card(13), card(2)]).category).toBe("three_of_a_kind");
    expect(evaluatePokerHand([card(9), card(9, 1), card(3), card(3, 1), card(13)]).category).toBe("two_pair");
    expect(evaluatePokerHand([card(11), card(11, 1), card(7), card(5), card(2)]).category).toBe("pair");
    expect(evaluatePokerHand([card(1, 0), card(13, 1), card(9, 2), card(5, 3), card(3, 0)]).category).toBe("high_card");
  });

  it("compares hands including kickers", () => {
    expect(comparePokerHands(
      evaluatePokerHand([card(1), card(1, 1), card(7), card(5), card(2)]),
      evaluatePokerHand([card(13), card(13, 1), card(7), card(5), card(2)]),
    )).toBeGreaterThan(0);
    expect(comparePokerHands(
      evaluatePokerHand([card(1, 0), card(13, 1), card(9, 2), card(5, 3), card(4, 0)]),
      evaluatePokerHand([card(1, 1), card(13, 2), card(9, 3), card(5, 0), card(3, 1)]),
    )).toBeGreaterThan(0);
    expect(comparePokerHands(
      evaluatePokerHand([card(9), card(9, 1), card(3), card(3, 1), card(13)]),
      evaluatePokerHand([card(9, 2), card(9, 3), card(2), card(2, 1), card(13, 1)]),
    )).toBeGreaterThan(0);
    expect(comparePokerHands(
      evaluatePokerHand([card(10, 0), card(9, 1), card(7, 2), card(5, 3), card(3, 0)]),
      evaluatePokerHand([card(10, 1), card(9, 2), card(7, 3), card(5, 0), card(3, 1)]),
    )).toBe(0);
  });

  it("dealer holds made hands and draws five on high card", () => {
    expect(chooseDealerHolds([card(7), card(7, 1), card(2), card(5), card(9)])).toEqual([true, true, false, false, false]);
    expect(chooseDealerHolds([card(4), card(4, 1), card(4, 2), card(13), card(2)])).toEqual([true, true, true, false, false]);
    expect(chooseDealerHolds([card(9), card(9, 1), card(3), card(3, 1), card(13)])).toEqual([true, true, true, true, false]);
    expect(chooseDealerHolds([card(5), card(6), card(7), card(8), card(9)])).toEqual([true, true, true, true, true]);
    expect(chooseDealerHolds([card(1, 0), card(13, 1), card(9, 2), card(5, 3), card(3, 0)])).toEqual([false, false, false, false, false]);
  });

  it("dealer draws only discarded cards from the deck", () => {
    const dealer = [card(7), card(7, 1), card(2), card(5), card(9)];
    const deck = [card(3), card(4)];
    const result = drawDealerCards(dealer, deck);
    expect(result[0]).toEqual(dealer[0]);
    expect(result[1]).toEqual(dealer[1]);
    expect(result[2]).toEqual(card(4));
    expect(result[3]).toEqual(card(3));
    expect(result[4]?.rank).toBe(9);
  });

  it("settles wins, pushes and losses with the paytable", () => {
    const win = settlePoker(
      [card(5, 0), card(6, 1), card(7, 2), card(8, 3), card(9, 0)],
      [card(1, 0), card(13, 1), card(9, 2), card(5, 3), card(3, 0)],
      10,
    );
    expect(win).toMatchObject({ result: "win", multiplier: 4, payout: 40, profit: 30 });

    const pairWin = settlePoker(
      [card(11), card(11, 1), card(7), card(5), card(3)],
      [card(10), card(10, 1), card(7, 1), card(5, 1), card(2, 1)],
      10,
    );
    expect(pairWin).toMatchObject({ result: "win", payout: 14, profit: 4 });

    const push = settlePoker(
      [card(1, 0), card(13, 1), card(9, 2), card(5, 3), card(3, 0)],
      [card(1, 1), card(13, 2), card(9, 3), card(5, 0), card(3, 1)],
      10,
    );
    expect(push).toMatchObject({ result: "push", payout: 10, profit: 0 });

    const lose = settlePoker(
      [card(1, 0), card(13, 1), card(9, 2), card(5, 3), card(3, 0)],
      [card(10), card(10, 1), card(7), card(6), card(2)],
      10,
    );
    expect(lose).toMatchObject({ result: "lose", payout: 0, profit: -10 });
  });
});
