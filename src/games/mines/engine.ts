export const MINES_GRID_SIZE = 5;
export const MINES_CELLS = MINES_GRID_SIZE * MINES_GRID_SIZE;
export const MINE_PRESETS = [3, 5, 7] as const;
export const DEFAULT_MINES = 5;
/** Hard cap on the cashout multiplier to keep the bot's bankroll safe. */
export const MAX_MINES_MULTIPLIER = 250;

export interface MinesOdds {
  /** Safe cells still unpicked. */
  safeRemaining: number;
  /** Cells still unpicked. */
  cellsRemaining: number;
  /** Probability the next picked cell is safe. */
  nextSafeChance: number;
  /** Current cashout multiplier (RTP-adjusted, capped). */
  multiplier: number;
  /** Cashout payout for the given stake. */
  payout: number;
}

/** Randomly places `count` unique mines across the 5×5 grid. */
export function placeMines(count: number, rng: () => number = Math.random): number[] {
  const mines = Math.max(0, Math.min(MINES_CELLS - 1, Math.floor(count)));
  const cells = Array.from({ length: MINES_CELLS }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = cells[i];
    cells[i] = cells[j];
    cells[j] = tmp;
  }
  return cells.slice(0, mines).sort((a, b) => a - b);
}

/** Probability of opening `safeOpened` safe cells in a row. */
export function survivalChance(mines: number, safeOpened: number): number {
  const safe = MINES_CELLS - Math.max(0, Math.min(MINES_CELLS - 1, Math.floor(mines)));
  if (safeOpened <= 0) return 1;
  if (safeOpened > safe) return 0;
  let chance = 1;
  for (let i = 0; i < safeOpened; i++) {
    chance *= (safe - i) / (MINES_CELLS - i);
  }
  return chance;
}

/** RTP-adjusted multiplier for the current number of opened safe cells. */
export function minesMultiplier(mines: number, safeOpened: number, rtp: number): number {
  if (safeOpened <= 0) return 1;
  const chance = survivalChance(mines, safeOpened);
  if (chance <= 0) return 0;
  return Math.min(MAX_MINES_MULTIPLIER, Math.max(1, rtp / chance));
}

export function minesPayout(
  stake: number,
  mines: number,
  safeOpened: number,
  rtp: number,
): number {
  if (stake <= 0) return 0;
  return Math.max(0, Math.floor(stake * minesMultiplier(mines, safeOpened, rtp) + 1e-9));
}

/** Odds/state helper used by UI and tests. */
export function getMinesOdds(
  stake: number,
  mines: number,
  safeOpened: number,
  rtp: number,
): MinesOdds {
  const safe = MINES_CELLS - mines;
  const cellsRemaining = Math.max(0, MINES_CELLS - safeOpened);
  const safeRemaining = Math.max(0, safe - safeOpened);
  return {
    safeRemaining,
    cellsRemaining,
    nextSafeChance: cellsRemaining > 0 ? safeRemaining / cellsRemaining : 0,
    multiplier: minesMultiplier(mines, safeOpened, rtp),
    payout: minesPayout(stake, mines, safeOpened, rtp),
  };
}
