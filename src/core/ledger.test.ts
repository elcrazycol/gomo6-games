import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  JsonPnlStore,
  PnlLedger,
  computeRtp,
  createLedgerState,
  formatPnlReport,
  recordPayoutInState,
  recordStakeInState,
  type PnlLedgerState,
  type PnlStore,
} from "./ledger";

class MemoryStore implements PnlStore {
  saves = 0;
  constructor(public state: PnlLedgerState = createLedgerState()) {}
  load(): PnlLedgerState {
    return this.state;
  }
  save(state: PnlLedgerState): void {
    this.state = state;
    this.saves++;
  }
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("PnL ledger engine", () => {
  it("records stakes and payouts per game and per UTC day with dedupe", () => {
    const state = createLedgerState();
    const day1 = Date.UTC(2026, 11, 27, 10, 0, 0);
    const day2 = Date.UTC(2026, 11, 28, 1, 0, 0);

    expect(recordStakeInState(state, "dice", 10, "pay-1", day1)).toBe(true);
    // Repeated paid update with the same payment id is ignored.
    expect(recordStakeInState(state, "dice", 10, "pay-1", day1)).toBe(false);
    expect(recordStakeInState(state, "dice", 25, "pay-2", day1)).toBe(true);
    expect(recordStakeInState(state, "blackjack", 50, "pay-3", day1)).toBe(true);
    // Invalid amounts are ignored.
    expect(recordStakeInState(state, "dice", 0, "pay-zero", day1)).toBe(false);
    expect(recordStakeInState(state, "dice", -5, "pay-neg", day1)).toBe(false);

    expect(recordPayoutInState(state, "dice", 58, "dice:s:r1:payout", day1)).toBe(true);
    // Retried payout with the same idempotency key is ignored.
    expect(recordPayoutInState(state, "dice", 58, "dice:s:r1:payout", day1)).toBe(false);
    expect(recordPayoutInState(state, "dice", 5, "dice:s:r2:payout", day2)).toBe(true);

    expect(state.games.dice).toEqual({
      stakeCount: 2,
      stakeVolume: 35,
      payoutCount: 2,
      payoutVolume: 63,
    });
    expect(state.games.blackjack).toEqual({
      stakeCount: 1,
      stakeVolume: 50,
      payoutCount: 0,
      payoutVolume: 0,
    });
    expect(state.days["2026-12-27"].dice).toEqual({
      stakeCount: 2,
      stakeVolume: 35,
      payoutCount: 1,
      payoutVolume: 58,
    });
    expect(state.days["2026-12-28"].dice).toEqual({
      stakeCount: 0,
      stakeVolume: 0,
      payoutCount: 1,
      payoutVolume: 5,
    });
    expect(computeRtp(state.games.dice)).toBeCloseTo(63 / 35, 10);
  });

  it("persists through the ledger wrapper and builds an HTML report", () => {
    const store = new MemoryStore();
    let now = Date.UTC(2026, 11, 27, 12, 0, 0);
    const ledger = new PnlLedger(store, () => now);

    expect(ledger.recordStake("dice", 50, "p1")).toBe(true);
    expect(ledger.recordStake("dice", 50, "p1")).toBe(false);
    expect(ledger.recordPayout("dice", 40, "k1")).toBe(true);
    expect(ledger.recordPayout("dice", 40, "k1")).toBe(false);
    expect(store.saves).toBe(2);

    const report = formatPnlReport(ledger.snapshot());
    expect(report).toContain("<b>📊 PnL по играм</b>");
    expect(report).toContain("Кубик");
    expect(report).toContain("ставок 1 (50 дропсов)");
    expect(report).toContain("выплат 1 (40 дропсов)");
    expect(report).toContain("профит +10 дропсов");
    expect(report).toContain("RTP 80,0%");
    expect(report).toContain("Сегодня (UTC 2026-12-27)");

    // Next UTC day: today section disappears, all-time totals remain.
    now = Date.UTC(2026, 11, 28, 12, 0, 0);
    const nextReport = formatPnlReport(ledger.snapshot());
    expect(nextReport).toContain("За всё время");
    expect(nextReport).not.toContain("Сегодня");
  });

  it("shows an empty state before any stakes are recorded", () => {
    const ledger = new PnlLedger(new MemoryStore(), () => 0);
    expect(formatPnlReport(ledger.snapshot())).toContain("Пока нет записанных ставок");
  });
});

describe("JsonPnlStore", () => {
  it("saves and reloads the ledger atomically", () => {
    const dir = mkdtempSync(join(tmpdir(), "gomo6-ledger-"));
    dirs.push(dir);
    const file = join(dir, "nested", "ledger.json");
    const store = new JsonPnlStore(file);
    const ledger = new PnlLedger(store, () => Date.UTC(2026, 11, 27, 12));

    ledger.recordStake("blackjack", 25, "bj-pay-1");
    ledger.recordPayout("blackjack", 50, "blackjack:s:r1:payout");

    const reloaded = new PnlLedger(new JsonPnlStore(file), () => Date.UTC(2026, 11, 27, 13));
    const snapshot = reloaded.snapshot();
    expect(snapshot.games.blackjack).toEqual({
      stakeCount: 1,
      stakeVolume: 25,
      payoutCount: 1,
      payoutVolume: 50,
    });
    expect(reloaded.recordStake("blackjack", 25, "bj-pay-1")).toBe(false);
  });

  it("returns a fresh state when the file does not exist", () => {
    const dir = mkdtempSync(join(tmpdir(), "gomo6-ledger-"));
    dirs.push(dir);
    const store = new JsonPnlStore(join(dir, "missing.json"));
    expect(store.load().games).toEqual({});
  });
});
