import type { Card } from "../deck";

export type PokerCategory =
  | "high_card"
  | "pair"
  | "two_pair"
  | "three_of_a_kind"
  | "straight"
  | "flush"
  | "full_house"
  | "four_of_a_kind"
  | "straight_flush"
  | "royal_flush";

export interface PokerHand {
  category: PokerCategory;
  /** Numeric category strength (higher wins). */
  rank: number;
  /** Tie-breaking ranks, most significant first. */
  key: number[];
}

export const POKER_CATEGORY_RANK: Record<PokerCategory, number> = {
  high_card: 0,
  pair: 1,
  two_pair: 2,
  three_of_a_kind: 3,
  straight: 4,
  flush: 5,
  full_house: 6,
  four_of_a_kind: 7,
  straight_flush: 8,
  royal_flush: 9,
};

export const POKER_LABELS: Record<PokerCategory, string> = {
  high_card: "HIGH CARD",
  pair: "PAIR",
  two_pair: "TWO PAIR",
  three_of_a_kind: "THREE OF A KIND",
  straight: "STRAIGHT",
  flush: "FLUSH",
  full_house: "FULL HOUSE",
  four_of_a_kind: "FOUR OF A KIND",
  straight_flush: "STRAIGHT FLUSH",
  royal_flush: "ROYAL FLUSH",
};

/** Win payouts: total returned multiplier (stake included) when the player beats the dealer. */
export const POKER_PAYTABLE: Record<PokerCategory, number> = {
  high_card: 1.2,
  pair: 1.4,
  two_pair: 1.8,
  three_of_a_kind: 2.2,
  straight: 4,
  flush: 5,
  full_house: 8,
  four_of_a_kind: 15,
  straight_flush: 60,
  royal_flush: 200,
};

export type PokerResult = "win" | "lose" | "push";

export interface PokerSettlement {
  result: PokerResult;
  playerHand: PokerHand;
  dealerHand: PokerHand;
  multiplier: number;
  /** Total returned to the player (stake included). */
  payout: number;
  profit: number;
}

/** Ace-high weight (1 → 14), used for pairs/flushes/high-card kickers. */
function weight(card: Card): number {
  return card.rank === 1 ? 14 : card.rank;
}

function makeHand(category: PokerCategory, key: number[]): PokerHand {
  return { category, rank: POKER_CATEGORY_RANK[category], key };
}

export function evaluatePokerHand(cards: readonly Card[]): PokerHand {
  const weights = cards.map(weight).sort((a, b) => b - a);
  const isFlush = cards.length === 5 && cards.every((c) => c.suit === cards[0].suit);

  const counts = new Map<number, { count: number; weight: number }>();
  for (const card of cards) {
    const entry = counts.get(card.rank) ?? { count: 0, weight: weight(card) };
    entry.count++;
    counts.set(card.rank, entry);
  }
  const groups = [...counts.values()].sort((a, b) => b.count - a.count || b.weight - a.weight);

  let straightHigh = 0;
  if (new Set(cards.map((c) => c.rank)).size === 5) {
    const natural = [...new Set(cards.map((c) => c.rank))].sort((a, b) => a - b);
    const isWheel = natural.length === 5 && natural[0] === 1 && natural[1] === 2 && natural[2] === 3 && natural[3] === 4 && natural[4] === 5;
    if (isWheel) {
      straightHigh = 5;
    } else if (weights[0] - weights[4] === 4) {
      straightHigh = weights[0];
    }
  }

  if (straightHigh > 0 && isFlush) {
    return makeHand(straightHigh === 14 ? "royal_flush" : "straight_flush", [straightHigh]);
  }
  if (groups[0]?.count === 4) {
    return makeHand("four_of_a_kind", [groups[0].weight, groups[1]?.weight ?? 0]);
  }
  if (groups[0]?.count === 3 && groups[1]?.count === 2) {
    return makeHand("full_house", [groups[0].weight, groups[1].weight]);
  }
  if (isFlush) {
    return makeHand("flush", weights);
  }
  if (straightHigh > 0) {
    return makeHand("straight", [straightHigh]);
  }
  if (groups[0]?.count === 3) {
    const kickers = groups.slice(1).map((g) => g.weight);
    return makeHand("three_of_a_kind", [groups[0].weight, ...kickers]);
  }
  if (groups[0]?.count === 2 && groups[1]?.count === 2) {
    return makeHand("two_pair", [groups[0].weight, groups[1].weight, groups[2]?.weight ?? 0]);
  }
  if (groups[0]?.count === 2) {
    const kickers = groups.slice(1).map((g) => g.weight);
    return makeHand("pair", [groups[0].weight, ...kickers]);
  }
  return makeHand("high_card", weights);
}

/** Compare two evaluated hands: positive when `a` is better, negative when `b` is better. */
export function comparePokerHands(a: PokerHand, b: PokerHand): number {
  if (a.rank !== b.rank) return a.rank - b.rank;
  const len = Math.max(a.key.length, b.key.length);
  for (let i = 0; i < len; i++) {
    const diff = (a.key[i] ?? 0) - (b.key[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function pokerHandLabel(hand: PokerHand): string {
  return POKER_LABELS[hand.category];
}

/**
 * Simple dealer draw strategy: keep standing hands (straight or better), keep
 * made pairs/trips/two pair components, otherwise draw a fresh five.
 */
export function chooseDealerHolds(cards: readonly Card[]): boolean[] {
  const hand = evaluatePokerHand(cards);
  if (hand.rank >= POKER_CATEGORY_RANK.straight) {
    return cards.map(() => true);
  }
  if (hand.rank <= POKER_CATEGORY_RANK.high_card) {
    return cards.map(() => false);
  }
  const counts = new Map<number, number>();
  for (const card of cards) counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1);

  let keepRanks: Set<number>;
  if (hand.category === "three_of_a_kind") {
    keepRanks = new Set([...counts.entries()].filter(([, count]) => count === 3).map(([rank]) => rank));
  } else if (hand.category === "two_pair") {
    keepRanks = new Set([...counts.entries()].filter(([, count]) => count === 2).map(([rank]) => rank));
  } else {
    // one pair
    keepRanks = new Set([...counts.entries()].filter(([, count]) => count === 2).map(([rank]) => rank));
  }
  return cards.map((card) => keepRanks.has(card.rank));
}

/** Replaces every non-held dealer card from the deck (mutates deck order). */
export function drawDealerCards(dealer: readonly Card[], deck: Card[]): Card[] {
  const holds = chooseDealerHolds(dealer);
  return dealer.map((card, index) => {
    if (holds[index]) return card;
    if (deck.length === 0) return card;
    return deck.pop() as Card;
  });
}

export function settlePoker(
  playerCards: readonly Card[],
  dealerCards: readonly Card[],
  stake: number,
): PokerSettlement {
  const playerHand = evaluatePokerHand(playerCards);
  const dealerHand = evaluatePokerHand(dealerCards);
  const cmp = comparePokerHands(playerHand, dealerHand);

  if (cmp > 0) {
    const multiplier = POKER_PAYTABLE[playerHand.category];
    const payout = Math.max(0, Math.floor(stake * multiplier + 1e-9));
    return {
      result: "win",
      playerHand,
      dealerHand,
      multiplier,
      payout,
      profit: payout - stake,
    };
  }
  if (cmp === 0) {
    return {
      result: "push",
      playerHand,
      dealerHand,
      multiplier: 1,
      payout: stake,
      profit: 0,
    };
  }
  return {
    result: "lose",
    playerHand,
    dealerHand,
    multiplier: 0,
    payout: 0,
    profit: -stake,
  };
}
