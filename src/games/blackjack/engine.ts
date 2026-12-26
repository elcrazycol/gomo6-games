import { createShoe, type Card } from "../deck";

export { createShoe };
export type { Card };

export type RoundResult = "blackjack" | "win" | "push" | "lose" | "bust";

export interface Settlement {
  result: RoundResult;
  /** Total returned to the player (stake included). Zero on a loss. */
  payout: number;
  /** Net win/loss relative to the stake. */
  profit: number;
}

/** Best blackjack total, counting aces as 11 and softening them when needed. */
export function handTotal(cards: readonly Card[]): number {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    if (card.rank === 1) {
      total += 11;
      aces++;
    } else if (card.rank >= 10) {
      total += 10;
    } else {
      total += card.rank;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

export function isBlackjack(cards: readonly Card[]): boolean {
  return cards.length === 2 && handTotal(cards) === 21;
}

/** Dealer stands on all 17s, including soft 17. */
export function dealerShouldHit(cards: readonly Card[]): boolean {
  return handTotal(cards) < 17;
}

/**
 * Settles a completed hand. Regular wins and natural blackjack pay 1:1
 * (payout = 2× stake, matching the Demo Echo Bot table); a push returns the
 * stake; a loss or bust returns nothing.
 */
export function settleRound(
  player: readonly Card[],
  dealer: readonly Card[],
  stake: number,
): Settlement {
  const playerTotal = handTotal(player);
  if (playerTotal > 21) {
    return { result: "bust", payout: 0, profit: -stake };
  }
  const dealerTotal = handTotal(dealer);
  const playerNatural = isBlackjack(player);
  const dealerNatural = isBlackjack(dealer);

  if (playerNatural && dealerNatural) {
    return { result: "push", payout: stake, profit: 0 };
  }
  if (playerNatural) {
    return { result: "blackjack", payout: stake * 2, profit: stake };
  }
  if (dealerNatural) {
    return { result: "lose", payout: 0, profit: -stake };
  }
  if (dealerTotal > 21 || playerTotal > dealerTotal) {
    return { result: "win", payout: stake * 2, profit: stake };
  }
  if (playerTotal === dealerTotal) {
    return { result: "push", payout: stake, profit: 0 };
  }
  return { result: "lose", payout: 0, profit: -stake };
}
