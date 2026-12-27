import { describe, expect, it } from "vitest";
import type { Card } from "../deck";
import {
  baccaratTotal,
  bankerShouldDraw,
  cardValue,
  dealBaccarat,
  isNatural,
  settleBaccarat,
} from "./engine";

const card = (rank: number, suit = 0): Card => ({ rank, suit: suit as Card["suit"] });

/** Cards are drawn from the end of the shoe (pop). */
const shoeFor = (...drawOrder: Card[]): Card[] => [...drawOrder].reverse();

describe("baccarat engine", () => {
  it("values cards and totals hands modulo 10", () => {
    expect(cardValue(card(1))).toBe(1);
    expect(cardValue(card(9))).toBe(9);
    expect(cardValue(card(10))).toBe(0);
    expect(cardValue(card(11))).toBe(0);
    expect(cardValue(card(12))).toBe(0);
    expect(cardValue(card(13))).toBe(0);
    expect(baccaratTotal([card(9), card(5)])).toBe(4);
    expect(baccaratTotal([card(10), card(9)])).toBe(9);
    expect(baccaratTotal([card(13), card(12), card(1)])).toBe(1);
    expect(baccaratTotal([])).toBe(0);
  });

  it("stops immediately on a natural and compares 8/9 totals", () => {
    // Player 9 (9 + K), Banker 8 (8 + K).
    const round = dealBaccarat(
      shoeFor(card(9), card(8), card(13), card(13)),
    );
    expect(round.natural).toBe(true);
    expect(round.player).toHaveLength(2);
    expect(round.banker).toHaveLength(2);
    expect(round.playerTotal).toBe(9);
    expect(round.bankerTotal).toBe(8);
    expect(round.result).toBe("player");

    // 8 vs 8 is a natural tie, no third cards.
    const tie = dealBaccarat(
      shoeFor(card(8), card(8), card(13), card(13)),
    );
    expect(tie.natural).toBe(true);
    expect(tie.result).toBe("tie");
    expect(isNatural(tie.player)).toBe(true);
    expect(isNatural([card(7), card(13)])).toBe(false);
  });

  it("follows the player and banker third-card rules", () => {
    // Player 5 draws (2+3), Banker 7 stands: 4+3 = 7.
    const bankerStands = dealBaccarat(
      shoeFor(card(2), card(4), card(3), card(3), card(13)),
    );
    expect(bankerStands.player).toHaveLength(3);
    expect(bankerStands.banker).toHaveLength(2);
    expect(bankerStands.playerTotal).toBe(5);
    expect(bankerStands.bankerTotal).toBe(7);
    expect(bankerStands.result).toBe("banker");

    // Player 6 stands (3+3), Banker 5 draws on 0-5 when player did not draw.
    const bankerDraws = dealBaccarat(
      shoeFor(card(3), card(2), card(3), card(3), card(13)),
    );
    expect(bankerDraws.player).toHaveLength(2);
    expect(bankerDraws.banker).toHaveLength(3);
    expect(bankerDraws.playerTotal).toBe(6);
    expect(bankerDraws.bankerTotal).toBe(5);

    // Player 5 draws a 6; Banker 6 must draw on third card 6 or 7.
    const bankerDrawsOnSix = dealBaccarat(
      shoeFor(card(2), card(6), card(3), card(13), card(6), card(4)),
    );
    expect(bankerDrawsOnSix.player).toHaveLength(3);
    expect(bankerDrawsOnSix.banker).toHaveLength(3);
    expect(bankerDrawsOnSix.playerTotal).toBe(1);
    expect(bankerDrawsOnSix.bankerTotal).toBe(0);
    expect(bankerDrawsOnSix.result).toBe("player");

    // Same totals but player third card 2: Banker 6 stands.
    const bankerStandsOnTwo = dealBaccarat(
      shoeFor(card(2), card(6), card(3), card(13), card(2)),
    );
    expect(bankerStandsOnTwo.player).toHaveLength(3);
    expect(bankerStandsOnTwo.banker).toHaveLength(2);
    expect(bankerStandsOnTwo.playerTotal).toBe(7);
    expect(bankerStandsOnTwo.bankerTotal).toBe(6);
  });

  it("implements the full banker drawing table", () => {
    expect(bankerShouldDraw(0, 9)).toBe(true);
    expect(bankerShouldDraw(2, 8)).toBe(true);
    expect(bankerShouldDraw(3, 8)).toBe(false);
    expect(bankerShouldDraw(3, 7)).toBe(true);
    expect(bankerShouldDraw(3, 9)).toBe(true);
    expect(bankerShouldDraw(4, 1)).toBe(false);
    expect(bankerShouldDraw(4, 2)).toBe(true);
    expect(bankerShouldDraw(4, 7)).toBe(true);
    expect(bankerShouldDraw(4, 8)).toBe(false);
    expect(bankerShouldDraw(5, 3)).toBe(false);
    expect(bankerShouldDraw(5, 4)).toBe(true);
    expect(bankerShouldDraw(5, 7)).toBe(true);
    expect(bankerShouldDraw(5, 8)).toBe(false);
    expect(bankerShouldDraw(6, 5)).toBe(false);
    expect(bankerShouldDraw(6, 6)).toBe(true);
    expect(bankerShouldDraw(6, 7)).toBe(true);
    expect(bankerShouldDraw(6, 8)).toBe(false);
    expect(bankerShouldDraw(7, 6)).toBe(false);
    // Player stood: banker draws on 0-5 only.
    expect(bankerShouldDraw(5, null)).toBe(true);
    expect(bankerShouldDraw(6, null)).toBe(false);
  });

  it("settles Player, Banker and Tie bets with standard payouts", () => {
    expect(settleBaccarat("player", "player", 10)).toMatchObject({
      payout: 20,
      profit: 10,
    });
    expect(settleBaccarat("player", "tie", 10)).toMatchObject({ payout: 10, profit: 0 });
    expect(settleBaccarat("player", "banker", 10)).toMatchObject({ payout: 0, profit: -10 });

    // Banker pays 0.95:1, floored to whole drops.
    expect(settleBaccarat("banker", "banker", 10)).toMatchObject({ payout: 19, profit: 9 });
    expect(settleBaccarat("banker", "banker", 5)).toMatchObject({ payout: 9, profit: 4 });
    expect(settleBaccarat("banker", "banker", 25)).toMatchObject({ payout: 48, profit: 23 });
    expect(settleBaccarat("banker", "tie", 10)).toMatchObject({ payout: 10, profit: 0 });
    expect(settleBaccarat("banker", "player", 10)).toMatchObject({ payout: 0, profit: -10 });

    // Tie pays 8:1.
    expect(settleBaccarat("tie", "tie", 10)).toMatchObject({ payout: 90, profit: 80 });
    expect(settleBaccarat("tie", "player", 10)).toMatchObject({ payout: 0, profit: -10 });
    expect(settleBaccarat("tie", "banker", 10)).toMatchObject({ payout: 0, profit: -10 });
  });
});
