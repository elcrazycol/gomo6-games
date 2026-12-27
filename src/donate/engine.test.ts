import { describe, expect, it } from "vitest";
import {
  applyAccrual,
  completePendingWithdrawal,
  computeBankLimit,
  coverageRatio,
  createDonateState,
  creditDeposit,
  isPaymentProcessed,
  markPaymentProcessed,
  MS_PER_DAY,
  planWithdraw,
  startPendingWithdrawal,
  totalLiabilities,
  userBalanceDrops,
  userBalanceRaw,
  type DonateMathConfig,
} from "./engine";

const cfg: DonateMathConfig = {
  dailyRate: 0.015,
  reserveMult: 4,
  slashCap: 0.25,
  healthFull: 1.5,
  healthThrottle: 1.1,
};

describe("donate engine", () => {
  it("grows shares at the full daily rate while the bank is healthy", () => {
    const state = createDonateState(0);
    creditDeposit(state, "u1", 100, { nowMs: 0, botBalance: 1000 }, cfg);
    expect(state.totalShares).toBeCloseTo(100, 10);
    expect(userBalanceDrops(state, "u1")).toBe(100);

    // 30 daily rebases at 1.5%: 100 * 1.015^30 ≈ 156.3
    applyAccrual(state, 30 * MS_PER_DAY, 1000, cfg);
    expect(userBalanceRaw(state, "u1")).toBeCloseTo(100 * 1.015 ** 30, 6);
    expect(userBalanceDrops(state, "u1")).toBe(156);
    expect(state.users.u1.deposited).toBe(100);
  });

  it("throttles accrual linearly between throttle and full coverage", () => {
    const state = createDonateState(0);
    creditDeposit(state, "u1", 100, { nowMs: 0, botBalance: 1000 }, cfg);
    // H = 130 / 100 = 1.3 → rate * (1.3 - 1.1) / (1.5 - 1.1) = 0.5 * 1.5% = 0.75%
    applyAccrual(state, MS_PER_DAY, 130, cfg);
    expect(state.price).toBeCloseTo(1.0075, 10);
    expect(userBalanceRaw(state, "u1")).toBeCloseTo(100.75, 10);
  });

  it("freezes accrual between ×1 and the throttle threshold", () => {
    const state = createDonateState(0);
    creditDeposit(state, "u1", 100, { nowMs: 0, botBalance: 1000 }, cfg);
    applyAccrual(state, 5 * MS_PER_DAY, 105, cfg);
    expect(state.price).toBe(1);
    expect(userBalanceDrops(state, "u1")).toBe(100);
  });

  it("slashes the share price when coverage drops below ×1, capped per day", () => {
    const state = createDonateState(0);
    creditDeposit(state, "u1", 100, { nowMs: 0, botBalance: 1000 }, cfg);

    // H = 0.8 → haircut 20%, price 0.8, liabilities 80, coverage back to 1.
    const slash = applyAccrual(state, MS_PER_DAY, 80, cfg);
    expect(slash.slashed).toBe(true);
    expect(state.price).toBeCloseTo(0.8, 10);
    expect(userBalanceDrops(state, "u1")).toBe(80);
    expect(coverageRatio(state, 80)).toBeCloseTo(1, 10);

    // H = 0.5 → haircut capped at 25% per day.
    const severe = createDonateState(0);
    creditDeposit(severe, "u1", 100, { nowMs: 0, botBalance: 1000 }, cfg);
    const severeSlash = applyAccrual(severe, MS_PER_DAY, 50, cfg);
    expect(severeSlash.slashed).toBe(true);
    expect(severe.price).toBeCloseTo(0.75, 10);
  });

  it("freezes accrual when the bank balance is unknown", () => {
    const state = createDonateState(0);
    creditDeposit(state, "u1", 100, { nowMs: 0, botBalance: 1000 }, cfg);
    const res = applyAccrual(state, 3 * MS_PER_DAY, null, cfg);
    expect(res.days).toBe(3);
    expect(state.price).toBe(1);
    expect(state.lastAccrualDay).toBe(3);
  });

  it("computes the ×4 withdrawal limit: B - X >= 4X", () => {
    expect(computeBankLimit(100, 4)).toBe(20);
    expect(computeBankLimit(99, 4)).toBe(19);
    expect(computeBankLimit(500, 4)).toBe(100);
    expect(computeBankLimit(4, 4)).toBe(0);
    expect(computeBankLimit(0, 4)).toBe(0);
    for (const balance of [1, 7, 99, 100, 1234]) {
      const x = computeBankLimit(balance, 4);
      expect(balance - x).toBeGreaterThanOrEqual(4 * x);
    }
  });

  it("plans partial withdrawals by mode and caps them by the bank limit", () => {
    const state = createDonateState(0);
    creditDeposit(state, "u1", 100, { nowMs: 0, botBalance: 1000 }, cfg);

    expect(planWithdraw(state, "u1", "all", 200)).toMatchObject({ requested: 100, amount: 100 });
    expect(planWithdraw(state, "u1", "25", 200)).toMatchObject({ requested: 25, amount: 25 });
    expect(planWithdraw(state, "u1", "50", 200)).toMatchObject({ requested: 50, amount: 50 });
    // Bank limit below requested: withdraw only what the bank can afford.
    expect(planWithdraw(state, "u1", "all", 40)).toMatchObject({ requested: 100, amount: 40 });
    expect(planWithdraw(state, "u1", "50", 40)).toMatchObject({ requested: 50, amount: 40 });
    // Zero bank limit blocks withdrawal.
    expect(planWithdraw(state, "u1", "all", 0).amount).toBe(0);
  });

  it("burns shares on withdrawal and keeps a stable idempotency key per attempt", () => {
    const state = createDonateState(0);
    creditDeposit(state, "u1", 100, { nowMs: 0, botBalance: 1000 }, cfg);
    const plan = planWithdraw(state, "u1", "all", 40);
    const pending = startPendingWithdrawal(state, "u1", plan.amount, "chat-1");
    expect(pending).toEqual({ key: "donate:withdraw:u1:1", amount: 40, chatId: "chat-1" });

    // Retry before completing must reuse the same pending withdrawal.
    expect(startPendingWithdrawal(state, "u1", 50, "chat-2")).toBe(pending);

    const completed = completePendingWithdrawal(state, "u1");
    expect(completed?.amount).toBe(40);
    expect(state.users.u1.withdrawn).toBe(40);
    expect(state.users.u1.withdrawSeq).toBe(1);
    expect(state.users.u1.pendingWithdrawal).toBeUndefined();
    expect(userBalanceDrops(state, "u1")).toBe(60);
    expect(state.totalShares).toBeCloseTo(60, 10);
    expect(totalLiabilities(state)).toBeCloseTo(60, 10);

    const next = startPendingWithdrawal(state, "u1", 10, "chat-1");
    expect(next.key).toBe("donate:withdraw:u1:2");
  });

  it("deduplicates paid payment ids", () => {
    const state = createDonateState(0);
    expect(isPaymentProcessed(state, "p1")).toBe(false);
    markPaymentProcessed(state, "p1");
    markPaymentProcessed(state, "p1");
    expect(state.processedPayments).toEqual(["p1"]);
    expect(isPaymentProcessed(state, "p1")).toBe(true);
    for (let i = 0; i < 600; i++) markPaymentProcessed(state, `p-${i}`);
    expect(state.processedPayments.length).toBeLessThanOrEqual(500);
  });
});
