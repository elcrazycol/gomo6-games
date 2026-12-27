import { createShoe, type Card } from "../deck";

export { createShoe };
export type { Card };

export const BACCARAT_DECKS = 8;

export type BaccaratBet = "player" | "banker" | "tie";
export type BaccaratResult = "player" | "banker" | "tie";

export interface BaccaratRound {
  player: Card[];
  banker: Card[];
  playerTotal: number;
  bankerTotal: number;
  result: BaccaratResult;
  natural: boolean;
}

export interface BaccaratSettlement {
  result: BaccaratResult;
  bet: BaccaratBet;
  /** Total returned to the player (stake included). Zero on a loss. */
  payout: number;
  /** Net win/loss relative to the stake. */
  profit: number;
}

/** Baccarat card values: ace = 1, 2–9 face value, 10/J/Q/K = 0. */
export function cardValue(card: Card): number {
  if (card.rank === 1) return 1;
  if (card.rank >= 10) return 0;
  return card.rank;
}

/** Hand total is the sum of card values modulo 10. */
export function baccaratTotal(cards: readonly Card[]): number {
  let sum = 0;
  for (const card of cards) sum += cardValue(card);
  return sum % 10;
}

export function isNatural(cards: readonly Card[]): boolean {
  return cards.length === 2 && baccaratTotal(cards) >= 8;
}

/**
 * Standard Punto Banco banker drawing rule when the player took a third card.
 * `playerThird` is the point value (0..9) of that third card.
 */
export function bankerShouldDraw(bankerTotal: number, playerThird: number | null): boolean {
  if (playerThird === null) return bankerTotal <= 5;
  if (bankerTotal <= 2) return true;
  if (bankerTotal === 3) return playerThird !== 8;
  if (bankerTotal === 4) return playerThird >= 2 && playerThird <= 7;
  if (bankerTotal === 5) return playerThird >= 4 && playerThird <= 7;
  if (bankerTotal === 6) return playerThird === 6 || playerThird === 7;
  return false;
}

function compareTotals(playerTotal: number, bankerTotal: number): BaccaratResult {
  if (playerTotal > bankerTotal) return "player";
  if (bankerTotal > playerTotal) return "banker";
  return "tie";
}

/**
 * Deals one Punto Banco round from the shoe (mutates the shoe via pop).
 * Deal order: player, banker, player, banker, then optional third cards.
 */
export function dealBaccarat(shoe: Card[]): BaccaratRound {
  const draw = (): Card => {
    const card = shoe.pop();
    if (!card) throw new Error("Baccarat shoe is empty");
    return card;
  };
  const player = [draw()];
  const banker = [draw()];
  player.push(draw());
  banker.push(draw());

  let playerTotal = baccaratTotal(player);
  let bankerTotal = baccaratTotal(banker);
  const natural = isNatural(player) || isNatural(banker);

  if (!natural) {
    let playerThird: number | null = null;
    if (playerTotal <= 5) {
      const card = draw();
      player.push(card);
      playerThird = cardValue(card);
      playerTotal = baccaratTotal(player);
    }
    if (bankerShouldDraw(bankerTotal, playerThird)) {
      banker.push(draw());
      bankerTotal = baccaratTotal(banker);
    }
  }

  return {
    player,
    banker,
    playerTotal,
    bankerTotal,
    result: compareTotals(playerTotal, bankerTotal),
    natural,
  };
}

/** Standard Punto Banco payouts: Player 1:1, Banker 0.95:1, Tie 8:1; ties push Player/Banker. */
export function settleBaccarat(
  bet: BaccaratBet,
  result: BaccaratResult,
  stake: number,
): BaccaratSettlement {
  const safeStake = Math.max(0, Math.floor(stake));
  let payout = 0;
  if (bet === "player") {
    if (result === "player") payout = safeStake * 2;
    else if (result === "tie") payout = safeStake;
  } else if (bet === "banker") {
    if (result === "banker") payout = Math.floor(safeStake * 1.95 + 1e-9);
    else if (result === "tie") payout = safeStake;
  } else if (bet === "tie") {
    if (result === "tie") payout = safeStake * 9;
  }
  return { result, bet, payout, profit: payout - safeStake };
}
