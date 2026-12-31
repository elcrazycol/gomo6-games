/** Preset target multipliers selectable in the Limbo UI. */
export const LIMBO_TARGETS = [1.5, 2, 3, 5, 10, 25, 50, 100] as const;
export const DEFAULT_LIMBO_TARGET = 2;
/** Largest preset target (keeps payouts bounded on the bot wallet). */
export const MAX_LIMBO_TARGET = LIMBO_TARGETS[LIMBO_TARGETS.length - 1];

/** Probability that a roll reaches at least `target` (RTP-adjusted). */
export function limboChance(target: number, rtp: number): number {
  if (!Number.isFinite(target) || target <= 0) return 0;
  if (target <= rtp) return 1;
  return rtp / target;
}

/**
 * Uniform roll on [rtp, +inf) with P(roll >= target) = rtp / target:
 * roll = rtp / (1 - rng()). rng() is expected in [0, 1).
 */
export function limboRoll(rtp: number, rng: () => number = Math.random): number {
  const raw = Math.max(0, Math.min(rng(), 1 - 1e-12));
  const u = 1 - raw;
  return rtp / u;
}

export function limboWin(target: number, roll: number): boolean {
  return Number.isFinite(roll) && roll + 1e-9 >= target;
}

export function limboTargetPayout(stake: number, target: number): number {
  if (stake <= 0 || !Number.isFinite(target) || target <= 0) return 0;
  return Math.max(0, Math.floor(stake * target + 1e-9));
}

export function limboPayout(stake: number, target: number, roll: number): number {
  if (!limboWin(target, roll)) return 0;
  return limboTargetPayout(stake, target);
}
