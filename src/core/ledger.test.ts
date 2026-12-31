import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  userProfileFromState,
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


  it("attributes stakes and payouts to players and builds a sorted profile snapshot", () => {
    const state = createLedgerState();
    const day = Date.UTC(2026, 11, 27, 12);
    expect(recordStakeInState(state, "dice", 10, "p-a1", day, "user-a")).toBe(true);
    expect(recordStakeInState(state, "blackjack", 50, "p-a2", day, "user-a")).toBe(true);
    expect(recordStakeInState(state, "mines", 25, "p-b1", day, "user-b")).toBe(true);
    expect(recordPayoutInState(state, "dice", 58, "k-a1", day, "user-a")).toBe(true);
    // Duplicate payout key must not double count for the player either.
    expect(recordPayoutInState(state, "dice", 58, "k-a1", day, "user-a")).toBe(false);
    // Global-only call still updates global totals without inventing a user.
    expect(recordStakeInState(state, "dice", 5, "p-anon", day)).toBe(true);
    expect(Object.keys(state.users)).toEqual(["user-a", "user-b"]);

    const profile = userProfileFromState(state, "user-a");
    expect(profile.totalGames).toBe(2);
    expect(profile.totalStakeVolume).toBe(60);
    expect(profile.totalPayoutVolume).toBe(58);
    expect(profile.net).toBe(-2);
    expect(profile.rtp).toBeCloseTo(58 / 60, 12);
    expect(profile.avgStake).toBe(30);
    expect(profile.games.map((game) => game.game)).toEqual(["blackjack", "dice"]);
    expect(profile.games[0]).toMatchObject({
      label: "Блэкджек",
      games: 1,
      stakeVolume: 50,
      payoutVolume: 0,
      net: -50,
      share: 0.5,
    });
    expect(profile.games[1]).toMatchObject({
      label: "Кубик",
      games: 1,
      stakeVolume: 10,
      payoutVolume: 58,
      net: 48,
      share: 0.5,
    });
    expect(profile.games[1].rtp).toBeCloseTo(5.8, 12);

    const other = userProfileFromState(state, "user-b");
    expect(other.totalGames).toBe(1);
    expect(other.net).toBe(-25);
    expect(other.rtp).toBe(0);
    expect(other.games.map((game) => game.label)).toEqual(["Mines"]);

    const empty = userProfileFromState(state, "nobody");
    expect(empty).toMatchObject({
      totalGames: 0,
      totalStakeVolume: 0,
      totalPayoutVolume: 0,
      net: 0,
      rtp: null,
      avgStake: 0,
      games: [],
    });
  });

  it("persists per-player stats and migrates legacy ledger files without users", () => {
    const dir = mkdtempSync(join(tmpdir(), "gomo6-ledger-"));
    dirs.push(dir);
    const file = join(dir, "ledger.json");
    const store = new JsonPnlStore(file);
    const ledger = new PnlLedger(store, () => Date.UTC(2026, 11, 27, 12));
    ledger.recordStake("plinko", 10, "pl-1", "user-1");
    ledger.recordPayout("plinko", 4, "plinko:s:r1:payout", "user-1");
    const reloaded = new PnlLedger(new JsonPnlStore(file), () => Date.UTC(2026, 11, 28, 12));
    const profile = reloaded.userProfile("user-1");
    expect(profile.totalGames).toBe(1);
    expect(profile.totalPayoutVolume).toBe(4);
    expect(profile.net).toBe(-6);
    expect(profile.games[0].label).toBe("Плинко");

    // Old JSON without the users field still loads cleanly.
    const legacyFile = join(dir, "legacy.json");
    writeFileSync(
      legacyFile,
      JSON.stringify({ version: 1, games: {}, days: {}, processedStakes: [], processedPayouts: [] }),
    );
    const legacy = new PnlLedger(new JsonPnlStore(legacyFile));
    expect(legacy.userProfile("user-1").totalGames).toBe(0);
    expect(legacy.snapshot().total.stakeCount).toBe(0);
  });
});
