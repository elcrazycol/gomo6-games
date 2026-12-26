export type DiceChoice = "low" | "seven" | "high";

export interface DiceOption {
  choice: DiceChoice;
  /** Winning outcomes out of 36. */
  count: number;
  chance: number;
  multiplier: number;
}

export interface DiceSettlement {
  sum: number;
  won: boolean;
  multiplier: number;
  /** Total returned to the player (stake included). Zero on a loss. */
  payout: number;
  profit: number;
}

export const DICE_OUTCOMES = 36;

const WINNING_COUNTS: Record<DiceChoice, number> = {
  low: 15, // 2..6
  seven: 6, // 7
  high: 15, // 8..12
};

export function getDiceOdds(rtp: number): Record<DiceChoice, DiceOption> {
  const make = (choice: DiceChoice): DiceOption => {
    const count = WINNING_COUNTS[choice];
    const chance = count / DICE_OUTCOMES;
    return {
      choice,
      count,
      chance,
      multiplier: Math.max(1, rtp / chance),
    };
  };
  return { low: make("low"), seven: make("seven"), high: make("high") };
}

export function rollDice(rng: () => number = Math.random): [number, number] {
  const die = () => 1 + Math.floor(rng() * 6);
  return [die(), die()];
}

export function resolveDiceChoice(choice: DiceChoice, sum: number): boolean {
  if (choice === "low") return sum < 7;
  if (choice === "seven") return sum === 7;
  return sum > 7;
}

export function settleDice(
  choice: DiceChoice,
  dice: readonly [number, number],
  stake: number,
  rtp: number,
): DiceSettlement {
  const sum = dice[0] + dice[1];
  const option = getDiceOdds(rtp)[choice];
  const won = resolveDiceChoice(choice, sum);
  const payout = won ? Math.max(0, Math.floor(stake * option.multiplier + 1e-9)) : 0;
  return {
    sum,
    won,
    multiplier: option.multiplier,
    payout,
    profit: payout - stake,
  };
}
