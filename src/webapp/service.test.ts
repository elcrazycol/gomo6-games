import { createHash, createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Bot } from "@gomo6/bot";
import type { GamesConfig } from "../config";
import { JsonPnlStore, PnlLedger } from "../core/ledger";
import { placeMines } from "../games/mines/engine";
import { ApiError, WebAppService } from "./service";
import { WebAppStore } from "./store";

const TOKEN = "gomo6_bot_test-token";

function makeConfig(dataDir: string, demo = true, origin = ""): GamesConfig {
  return {
    token: TOKEN,
    baseUrl: "http://localhost:8080",
    stakes: [5, 10, 25, 50],
    paymentTtlSeconds: 600,
    rtp: 0.98,
    donate: {
      dailyRate: 0.015,
      reserveMult: 4,
      slashCap: 0.25,
      healthFull: 1.5,
      healthThrottle: 1.1,
      amounts: [10, 25, 50, 100],
      maxAmount: 1000000,
      storePath: join(dataDir, "donate.json"),
    },
    ledger: { storePath: join(dataDir, "ledger.json"), adminIds: [] },
    paymentsStorePath: join(dataDir, "payments.json"),
    webapp: {
      port: 3000,
      origin,
      url: "https://app.test/",
      dataPath: join(dataDir, "webapp.json"),
      demo,
    },
  };
}

function makeService(dataDir: string, demo = true, origin = ""): WebAppService {
  const config = makeConfig(dataDir, demo, origin);
  const ledger = new PnlLedger(new JsonPnlStore(join(dataDir, "ledger.json")));
  const store = new WebAppStore(join(dataDir, "webapp.json"));
  return new WebAppService({} as Bot, config, ledger, store, () => 0.5);
}

function signedInitData(overrides: Record<string, string> = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const params: Record<string, string> = {
    user: JSON.stringify({ id: "u1", first_name: "Тест", username: "tester" }),
    chat_instance: "chat-1",
    chat_type: "private",
    auth_date: String(now),
    exp: String(now + 900),
    aud: "https://app.test",
    ...overrides,
  };
  const dcs = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("\n");
  const tokenHash = createHash("sha256").update(TOKEN).digest("hex");
  const secret = createHmac("sha256", "WebAppData").update(tokenHash).digest();
  const hash = createHmac("sha256", secret).update(dcs).digest("hex");
  return new URLSearchParams({ ...params, hash }).toString();
}

describe("WebAppService", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "g6-webapp-"));
  });
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("validates signed initData and rejects tampering in production mode", () => {
    const service = makeService(dir, false, "https://app.test");
    const session = service.authenticate(signedInitData());
    expect(session.userId).toBe("u1");
    expect(session.chatId).toBe("chat-1");
    expect(service.me(session).balance).toBe(0);
    expect(() => service.authenticate(signedInitData({ hash: "bad" }))).toThrow(ApiError);
    expect(() => service.authenticate(signedInitData({ aud: "https://evil.test" }))).toThrow(ApiError);
    expect(() => service.authenticate(undefined)).toThrow(ApiError);
  });

  it("supports demo wallet, top-ups, withdrawals and stats", async () => {
    const service = makeService(dir);
    const session = service.authenticate(undefined);
    expect(service.me(session).balance).toBe(1000);

    const dice = service.playDice(session, { stake: 10, choice: "low" });
    expect(dice.dice).toEqual([4, 4]);
    expect(dice.balance).toBe(990);

    const plinko = service.dropPlinko(session, { stake: 5, risk: "medium", count: 5 });
    expect(plinko.balls).toHaveLength(5);
    expect(plinko.totalStake).toBe(25);
    expect(plinko.balls.every((ball) => ball.path.length === 12)).toBe(true);

    const topup = await service.createTopup(session, 100);
    expect(topup.demo).toBe(true);
    expect(service.me(session).balance).toBe(plinko.balance + 100);

    const withdrawal = await service.withdraw(session, 50);
    expect(withdrawal.balance).toBe(service.me(session).balance + 0);

    const me = service.me(session);
    expect(me.stats.dice?.games).toBe(1);
    expect(me.stats.plinko?.stake).toBe(25);
    expect(me.history.length).toBe(2);
    await expect(service.withdraw(session, 999999)).rejects.toThrow(ApiError);
  });

  it("handles stateful Mines, Crash, Blackjack and Hi-Lo rounds", () => {
    const service = makeService(dir);
    const session = service.authenticate(undefined);

    const mines = service.startMines(session, { stake: 10, mines: 5 });
    const mineSet = placeMines(5, () => 0.5);
    const safeCell = Array.from({ length: 25 }, (_, index) => index).find(
      (index) => !mineSet.includes(index),
    ) as number;
    const open = service.openMinesCell(session, { roundId: mines.roundId, cell: safeCell });
    expect(open.hit).toBe(false);
    expect(open.opened).toContain(safeCell);
    const cashout = service.cashoutMines(session, { roundId: mines.roundId });
    expect(cashout.payout).toBeGreaterThan(0);
    expect(cashout.balance).toBe(service.store.balance(session.userId));

    const crash = service.startCrash(session, { stake: 10 });
    const cash = service.crashCashout(session, { roundId: crash.roundId });
    expect(cash.won).toBe(true);
    expect(cash.payout).toBeGreaterThanOrEqual(10);
    expect(cash.crashPoint).toBeGreaterThanOrEqual(1);

    const bj = service.dealBlackjack(session, { stake: 10 });
    expect(bj.player).toHaveLength(2);
    if (bj.playing) {
      const stand = service.standBlackjack(session, { roundId: bj.roundId });
      expect(stand.dealer.length).toBeGreaterThanOrEqual(2);
      expect(stand.outcome.profit).toBe(stand.outcome.payout - 10);
    }

    const hilo = service.startHiLo(session, { stake: 10 });
    expect(hilo.card.rank).toBeGreaterThanOrEqual(1);
    expect(hilo.odds.higher !== null || hilo.odds.lower !== null).toBe(true);
    const guess = service.guessHiLo(session, { roundId: hilo.roundId, choice: "higher" });
    expect(["win", "lose", "tie"]).toContain(guess.result);
  });
});
