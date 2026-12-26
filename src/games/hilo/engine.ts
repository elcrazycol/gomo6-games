import type { Card } from "../deck";

export type HiLoChoice = "higher" | "lower";
export type HiLoGuessResult = "win" | "lose" | "tie";

export interface HiLoOption {
  /** Cards still in the shoe that make this guess win. */
  count: number;
  /** Unconditional win probability for the next draw (ties lose). */
  chance: number;
  /** Payout multiplier for this one correct guess (RTP-adjusted). */
  multiplier: number;
}

export interface HiLoOdds {
  higher: HiLoOption | null;
  lower: HiLoOption | null;
  equal: number;
  total: number;
}

function makeOption(count: number, total: number, rtp: number): HiLoOption | null {
  if (count <= 0 || total <= 0) return null;
  const chance = count / total;
  return {
    count,
    chance,
    multiplier: Math.max(1, rtp / chance),
  };
}

/**
 * Calculates next-card odds from the remaining shoe for a visible card.
 * Ranks are ordered Ace (1) < 2 < ... < 10 < J (11) < Q (12) < K (13).
 * Equal ranks are ties and lose the round, so they stay in the denominator.
 */
export function getHiLoOdds(
  deck: readonly Card[],
  current: Card,
  rtp: number,
): HiLoOdds {
  let higher = 0;
  let lower = 0;
  let equal = 0;
  for (const card of deck) {
    if (card.rank > current.rank) higher++;
    else if (card.rank < current.rank) lower++;
    else equal++;
  }
  const total = deck.length;
  return {
    higher: makeOption(higher, total, rtp),
    lower: makeOption(lower, total, rtp),
    equal,
    total,
  };
}

/** One guess against the next drawn card. Equal rank is a tie and loses. */
export function resolveHiLoGuess(
  choice: HiLoChoice,
  current: Card,
  next: Card,
): HiLoGuessResult {
  if (next.rank === current.rank) return "tie";
  if (choice === "higher" && next.rank > current.rank) return "win";
  if (choice === "lower" && next.rank < current.rank) return "win";
  return "lose";
}
