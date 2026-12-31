export const PLINKO_ROWS = 12;
export const PLINKO_BUCKETS = PLINKO_ROWS + 1;
/** RTP the base multiplier tables are tuned to. */
export const PLINKO_BASE_RTP = 0.98;
export const MAX_PLINKO_MULTIPLIER = 250;

export type PlinkoRisk = "low" | "medium" | "high";

export interface PlinkoRiskPreset {
  key: PlinkoRisk;
  label: string;
  multipliers: readonly number[];
}

export const PLINKO_RISKS: readonly PlinkoRiskPreset[] = [
  {
    key: "low",
    label: "Низкий",
    multipliers: [8.4, 3, 1.6, 1.4, 1.1, 1, 0.46, 1, 1.1, 1.4, 1.6, 3, 8.4],
  },
  {
    key: "medium",
    label: "Средний",
    multipliers: [36, 11, 4, 2, 1.1, 0.6, 0.25, 0.6, 1.1, 2, 4, 11, 36],
  },
  {
    key: "high",
    label: "Высокий",
    multipliers: [172, 24, 8.1, 2, 0.65, 0.2, 0.2, 0.2, 0.65, 2, 8.1, 24, 172],
  },
] as const;

export const DEFAULT_PLINKO_RISK: PlinkoRisk = "medium";

export function isPlinkoRisk(value: unknown): value is PlinkoRisk {
  return value === "low" || value === "medium" || value === "high";
}

export function plinkoRisk(risk: PlinkoRisk): PlinkoRiskPreset {
  return PLINKO_RISKS.find((item) => item.key === risk) ?? PLINKO_RISKS[1];
}

/** Probability of every bucket for a 12-row binomial board. */
export function bucketProbabilities(rows = PLINKO_ROWS): number[] {
  const n = Math.max(1, Math.floor(rows));
  let coefficients = [1];
  for (let row = 0; row < n; row++) {
    const next = new Array<number>(coefficients.length + 1).fill(0);
    for (let i = 0; i < coefficients.length; i++) {
      next[i] += coefficients[i];
      next[i + 1] += coefficients[i];
    }
    coefficients = next;
  }
  const total = 2 ** n;
  return coefficients.map((value) => value / total);
}

/** Base table multiplier, optionally scaled to a custom RTP. */
export function plinkoMultiplier(
  risk: PlinkoRisk,
  bucket: number,
  rtp = PLINKO_BASE_RTP,
): number {
  const preset = plinkoRisk(risk);
  if (!Number.isInteger(bucket) || bucket < 0 || bucket >= preset.multipliers.length) {
    return 0;
  }
  const base = preset.multipliers[bucket];
  const scale = rtp / PLINKO_BASE_RTP;
  return Math.min(MAX_PLINKO_MULTIPLIER, base * scale);
}

export function plinkoPayout(
  stake: number,
  risk: PlinkoRisk,
  bucket: number,
  rtp = PLINKO_BASE_RTP,
): number {
  if (stake <= 0) return 0;
  return Math.max(0, Math.floor(stake * plinkoMultiplier(risk, bucket, rtp) + 1e-9));
}

/** Theoretical RTP of a risk table before integer payout rounding. */
export function plinkoEv(risk: PlinkoRisk, rtp = PLINKO_BASE_RTP): number {
  const probabilities = bucketProbabilities();
  let total = 0;
  for (let bucket = 0; bucket < PLINKO_BUCKETS; bucket++) {
    total += probabilities[bucket] * plinkoMultiplier(risk, bucket, rtp);
  }
  return total;
}

/** Generates a 12-step path: 0 = left bounce, 1 = right bounce. */
export function generatePlinkoPath(rng: () => number = Math.random): number[] {
  const steps: number[] = [];
  for (let i = 0; i < PLINKO_ROWS; i++) {
    steps.push(rng() < 0.5 ? 0 : 1);
  }
  return steps;
}

/** Final bucket index = number of right bounces in the path. */
export function pathBucket(steps: readonly number[]): number {
  let rights = 0;
  for (const step of steps) rights += step === 1 ? 1 : 0;
  return rights;
}

/** Number of right bounces after the first `count` steps (for frame render). */
export function rightsAfter(steps: readonly number[], count: number): number {
  let rights = 0;
  const limit = Math.max(0, Math.min(steps.length, Math.floor(count)));
  for (let i = 0; i < limit; i++) rights += steps[i] === 1 ? 1 : 0;
  return rights;
}
