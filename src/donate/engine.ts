export const MS_PER_DAY = 86_400_000;

export interface DonateMathConfig {
  /** Daily share price increase while the bank is healthy (e.g. 0.015 = 1.5%/day). */
  dailyRate: number;
  /** Reserve multiplier for withdrawals: after paying X the bank keeps at least reserveMult * X. */
  reserveMult: number;
  /** Maximum share price haircut per day when the bank cannot cover liabilities. */
  slashCap: number;
  /** Coverage ratio at/above which the full daily rate applies. */
  healthFull: number;
  /** Coverage ratio below which accrual is throttled, and below 1 the bank slashes shares. */
  healthThrottle: number;
}

export interface PendingWithdrawal {
  /** Stable idempotency key: retries reuse the same key so drops are never paid twice. */
  key: string;
  amount: number;
  chatId: string;
}

export interface DonateUser {
  /** Total drops ever donated by this user. */
  deposited: number;
  /** Total drops ever withdrawn by this user. */
  withdrawn: number;
  /** Current share balance. User balance in drops is shares * state.price. */
  shares: number;
  /** Number of successfully completed withdrawals (used for idempotency keys). */
  withdrawSeq: number;
  pendingWithdrawal?: PendingWithdrawal;
}

export interface DonateState {
  version: 1;
  /** Drops per 1 share. Starts at 1 and is rebased globally every UTC day. */
  price: number;
  /** UTC day number of the last applied rebase. */
  lastAccrualDay: number;
  totalShares: number;
  users: Record<string, DonateUser>;
  /** Recent paid payment ids, so duplicate update delivery cannot credit twice. */
  processedPayments: string[];
}

export type WithdrawMode = "all" | "25" | "50";

export interface AccrualResult {
  days: number;
  slashed: boolean;
  growthFactor: number;
}

export function utcDay(nowMs: number): number {
  return Math.floor(nowMs / MS_PER_DAY);
}

export function createDonateState(nowMs: number): DonateState {
  return {
    version: 1,
    price: 1,
    lastAccrualDay: utcDay(nowMs),
    totalShares: 0,
    users: {},
    processedPayments: [],
  };
}

export function totalLiabilities(state: DonateState): number {
  return state.totalShares * state.price;
}

export function userBalanceRaw(state: DonateState, userId: string): number {
  const user = state.users[userId];
  return user ? user.shares * state.price : 0;
}

/** Whole drops available to the user (floored, with a tiny epsilon for float dust). */
export function userBalanceDrops(state: DonateState, userId: string): number {
  return Math.max(0, Math.floor(userBalanceRaw(state, userId) + 1e-9));
}

export function coverageRatio(state: DonateState, botBalance: number): number {
  const liabilities = totalLiabilities(state);
  if (liabilities <= 0) return Infinity;
  return botBalance / liabilities;
}

/**
 * Applies lazy daily rebase for every elapsed UTC day.
 *
 * Uses the current bot balance for each elapsed day (a safe approximation for
 * offline gaps): healthy bank grows the share price, low coverage throttles it,
 * and coverage below 1 slashes the share price proportionally (capped per day).
 * When the balance is unknown (null), accrual is frozen for the elapsed days.
 */
export function applyAccrual(
  state: DonateState,
  nowMs: number,
  botBalance: number | null,
  cfg: DonateMathConfig,
): AccrualResult {
  const today = utcDay(nowMs);
  const days = today - state.lastAccrualDay;
  if (days <= 0) return { days: 0, slashed: false, growthFactor: 1 };

  const startPrice = state.price;
  const liabilities = totalLiabilities(state);
  if (liabilities <= 0 || state.price <= 0) {
    state.lastAccrualDay = today;
    return { days, slashed: false, growthFactor: 1 };
  }
  if (botBalance === null || !Number.isFinite(botBalance)) {
    state.lastAccrualDay = today;
    return { days, slashed: false, growthFactor: 1 };
  }

  const rate = Math.max(0, cfg.dailyRate);
  const full = Math.max(1, cfg.healthFull);
  const throttle = Math.min(Math.max(1, cfg.healthThrottle), full - 1e-9);
  const span = full - throttle;
  const slashCap = Math.min(1, Math.max(0, cfg.slashCap));

  let slashed = false;
  // A very long offline gap is capped to avoid pathological loops; the day
  // counter still advances to today.
  const iterations = Math.min(days, 10_000);
  for (let i = 0; i < iterations; i++) {
    const currentLiabilities = totalLiabilities(state);
    if (currentLiabilities <= 0) break;
    const health = botBalance / currentLiabilities;
    let factor = 1;
    if (health >= full) {
      factor = 1 + rate;
    } else if (health >= throttle) {
      factor = 1 + rate * ((health - throttle) / span);
    } else if (health < 1) {
      const haircut = Math.min(slashCap, 1 - health);
      factor = 1 - haircut;
      if (haircut > 0) slashed = true;
    }
    if (!Number.isFinite(factor) || factor <= 0) factor = 1;
    state.price *= factor;
  }

  state.lastAccrualDay = today;
  const growthFactor = startPrice > 0 ? state.price / startPrice : 1;
  return { days, slashed, growthFactor };
}

export function isPaymentProcessed(state: DonateState, paymentId: string): boolean {
  return state.processedPayments.includes(paymentId);
}

export function markPaymentProcessed(state: DonateState, paymentId: string, limit = 500): void {
  if (state.processedPayments.includes(paymentId)) return;
  state.processedPayments.push(paymentId);
  if (state.processedPayments.length > limit) {
    state.processedPayments.splice(0, state.processedPayments.length - limit);
  }
}

/**
 * Accrues up to now, then converts the donated drops into shares at the current
 * share price and credits them to the user.
 */
export function creditDeposit(
  state: DonateState,
  userId: string,
  amount: number,
  opts: { nowMs: number; botBalance: number | null },
  cfg: DonateMathConfig,
): { shares: number; price: number } {
  const value = Math.floor(amount);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("Deposit amount must be a positive integer");
  }
  applyAccrual(state, opts.nowMs, opts.botBalance, cfg);
  if (state.price <= 0 || !Number.isFinite(state.price)) {
    throw new Error("Share price is invalid");
  }
  const shares = value / state.price;
  const user = state.users[userId] ?? {
    deposited: 0,
    withdrawn: 0,
    shares: 0,
    withdrawSeq: 0,
  };
  user.deposited += value;
  user.shares += shares;
  state.users[userId] = user;
  state.totalShares += shares;
  return { shares, price: state.price };
}

/**
 * Maximum payout such that after paying `X` the bank keeps at least
 * reserveMult * X: B - X >= kX  =>  X <= floor(B / (k + 1)).
 */
export function computeBankLimit(botBalance: number, reserveMult: number): number {
  if (!Number.isFinite(botBalance) || botBalance <= 0) return 0;
  const k = Math.max(0, reserveMult);
  return Math.max(0, Math.floor(botBalance / (k + 1) + 1e-9));
}

export interface WithdrawPlan {
  userBalance: number;
  bankLimit: number;
  requested: number;
  amount: number;
}

export function planWithdraw(
  state: DonateState,
  userId: string,
  mode: WithdrawMode,
  bankLimit: number,
): WithdrawPlan {
  const userBalance = userBalanceDrops(state, userId);
  let requested = userBalance;
  if (mode === "25") requested = Math.max(1, Math.floor(userBalance * 0.25));
  else if (mode === "50") requested = Math.max(1, Math.floor(userBalance * 0.5));
  requested = Math.min(requested, userBalance);
  const amount = Math.max(0, Math.min(requested, bankLimit));
  return { userBalance, bankLimit, requested, amount };
}

/**
 * Stores a pending withdrawal before calling the payout API. On a failed or
 * uncertain transfer the same pending withdrawal (same idempotency key and
 * amount) is retried on the next attempt, so the user is never paid twice.
 */
export function startPendingWithdrawal(
  state: DonateState,
  userId: string,
  amount: number,
  chatId: string,
): PendingWithdrawal {
  const user = state.users[userId];
  if (!user) throw new Error("User not found");
  if (user.pendingWithdrawal) return user.pendingWithdrawal;
  const key = `donate:withdraw:${userId}:${user.withdrawSeq + 1}`;
  user.pendingWithdrawal = { key, amount, chatId };
  return user.pendingWithdrawal;
}

/** Burns shares for the pending withdrawal and marks it as completed. */
export function completePendingWithdrawal(
  state: DonateState,
  userId: string,
): { amount: number; burnedShares: number } | null {
  const user = state.users[userId];
  const pending = user?.pendingWithdrawal;
  if (!user || !pending) return null;
  let burn = pending.amount / state.price;
  if (!Number.isFinite(burn) || burn < 0) burn = 0;
  if (burn > user.shares) burn = user.shares;
  user.shares -= burn;
  state.totalShares -= burn;
  if (user.shares < 1e-12) {
    state.totalShares -= user.shares;
    user.shares = 0;
  }
  if (state.totalShares < 0) state.totalShares = 0;
  user.withdrawn += pending.amount;
  user.withdrawSeq += 1;
  delete user.pendingWithdrawal;
  return { amount: pending.amount, burnedShares: burn };
}

export function formatPercent(rate: number): string {
  const percent = rate * 100;
  return `${percent.toFixed(2).replace(/\.?0+$/, "").replace(".", ",")}%`;
}
