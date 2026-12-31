/** Hard cap on the crash multiplier to keep the bot's wallet safe. */
export const MAX_CRASH_MULTIPLIER = 250;
/** Time constant for the exponential growth: M(t) = exp(t / tau). */
export const CRASH_GROWTH_TAU_SECONDS = 2.5;

/**
 * Crash point distribution:
 * P(crashPoint >= m) = rtp / m for m >= 1, with a floor at 1.00.
 * The remaining 2% (for RTP 98%) is the instant crash at x1.00.
 */
export function crashPoint(rtp: number, rng: () => number = Math.random): number {
  const raw = Math.max(0, Math.min(rng(), 1 - 1e-12));
  const value = rtp / (1 - raw);
  return Math.min(MAX_CRASH_MULTIPLIER, Math.max(1, value));
}

/** Probability a crash point reaches at least `target`. */
export function crashChance(target: number, rtp: number): number {
  if (!Number.isFinite(target) || target <= 1) return target <= 0 ? 0 : 1;
  return Math.min(1, rtp / target);
}

/** Multiplier shown at `elapsedMs` into the flight (floored to 2 decimals). */
export function crashMultiplierAt(
  elapsedMs: number,
  tauSeconds: number = CRASH_GROWTH_TAU_SECONDS,
): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 1;
  const tauMs = Math.max(1, tauSeconds * 1000);
  const raw = Math.exp(elapsedMs / tauMs);
  const floored = Math.floor(raw * 100 + 1e-9) / 100;
  return Math.min(MAX_CRASH_MULTIPLIER, Math.max(1, floored));
}

/** Flight duration in milliseconds until the rocket reaches `point`. */
export function crashTimeMs(
  point: number,
  tauSeconds: number = CRASH_GROWTH_TAU_SECONDS,
): number {
  if (!Number.isFinite(point) || point <= 1) return 0;
  return Math.log(point) * tauSeconds * 1000;
}

export function crashPayout(stake: number, multiplier: number): number {
  if (stake <= 0 || !Number.isFinite(multiplier) || multiplier <= 0) return 0;
  return Math.max(0, Math.floor(stake * multiplier + 1e-9));
}
