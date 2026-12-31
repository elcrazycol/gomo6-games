import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import { PaymentRegistry } from "../../core/payments";
import { CrashController, type CrashClock } from "./controller";

const config: GamesConfig = {
  token: "test",
  baseUrl: "http://localhost",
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
    maxAmount: 1_000_000,
    storePath: "data/donate.test.json",
  },
  ledger: {
    storePath: "data/ledger.test.json",
    adminIds: [],
  },
};

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

interface ManualClock {
  clock: CrashClock;
  advance(ms: number): Promise<void>;
  jump(ms: number): void;
}

function manualClock(): ManualClock {
  let now = 0;
  const waiters: Array<{ at: number; resolve: () => void }> = [];
  return {
    clock: {
      now: () => now,
      sleep: (ms: number) =>
        new Promise<void>((resolve) => {
          waiters.push({ at: now + ms, resolve });
        }),
    },
    async advance(ms: number) {
      const target = now + ms;
      for (let guard = 0; guard < 500; guard++) {
        await flushMicrotasks();
        let index = -1;
        for (let i = 0; i < waiters.length; i++) {
          if (waiters[i].at <= target && (index < 0 || waiters[i].at < waiters[index].at)) {
            index = i;
          }
        }
        if (index < 0) break;
        const waiter = waiters.splice(index, 1)[0];
        now = Math.max(now, waiter.at);
        waiter.resolve();
        await flushMicrotasks();
      }
      now = target;
      await flushMicrotasks();
    },
    jump(ms: number) {
      now += ms;
    },
  };
}

interface Setup {
  controller: CrashController;
  created: Array<Record<string, any>>;
  cancelled: string[];
  transfers: Array<Record<string, any>>;
  photos: Array<Record<string, any>>;
  edits: Array<Record<string, any>>;
  ledger: { recordStake: ReturnType<typeof vi.fn>; recordPayout: ReturnType<typeof vi.fn> };
  time: ManualClock;
}

function setup(rng: () => number, frameDelayMs = 300): Setup {
  const created: Array<Record<string, any>> = [];
  const cancelled: string[] = [];
  const transfers: Array<Record<string, any>> = [];
  const photos: Array<Record<string, any>> = [];
  const edits: Array<Record<string, any>> = [];

  const bot = {
    getDropsBalance: vi.fn().mockResolvedValue({ drops: 1000, currency: "drops" }),
    createDropsPayment: vi.fn(async (params: Record<string, any>) => {
      const id = `pay-${params.amount}-${created.length + 1}`;
      created.push({ ...params, id });
      return { id, amount: params.amount };
    }),
    cancelDropsPayment: vi.fn(async ({ payment_id }: { payment_id: string }) => {
      cancelled.push(payment_id);
      return { id: payment_id };
    }),
    transferDrops: vi.fn(async (params: Record<string, any>) => {
      transfers.push(params);
      return { id: "payout" };
    }),
    sendPhoto: vi.fn(async (params: Record<string, any>) => {
      photos.push(params);
      return { message_id: "msg-1" };
    }),
    editMessageMedia: vi.fn(async (params: Record<string, any>) => {
      edits.push(params);
      return { message_id: "msg-1" };
    }),
  } as unknown as Bot;

  const ledger = { recordStake: vi.fn(), recordPayout: vi.fn() };
  const time = manualClock();
  const controller = new CrashController(
    bot,
    config,
    new PaymentRegistry(bot),
    ledger,
    rng,
    { frameDelayMs, clock: time.clock },
  );
  return { controller, created, cancelled, transfers, photos, edits, ledger, time };
}

function makeCtx(data: string, userId = "user"): any {
  return {
    data,
    chatId: "chat",
    from: { id: userId },
    answer: vi.fn().mockResolvedValue(true),
  };
}

function flatButtons(markup: any): any[] {
  return (markup?.inline_keyboard ?? []).flat();
}

function sessionOf(controller: CrashController, gameId: string): any {
  return (controller as any).sessions.get(gameId);
}

// rng 0.804 -> crash point 0.98 / 0.196 = 5.00, crash time ~4023.6ms.
const crashAtFive = () => 0.804;

describe("crash controller", () => {
  it("starts on payment, ticks the multiplier and cashes out before the crash", async () => {
    const t = setup(crashAtFive);
    await t.controller.start("chat", "user");

    expect(t.created).toHaveLength(4);
    expect(t.created.every((p) => p.payload.game === "crash")).toBe(true);
    const gameId = t.created[0].payload.gameId as string;

    const betKeyboard = t.photos[0].reply_markup.inline_keyboard as any[][];
    expect(betKeyboard).toHaveLength(3);
    expect(betKeyboard[0].map((b) => b.text)).toEqual(["5 дропсов", "10 дропсов"]);
    expect(betKeyboard[1].map((b) => b.text)).toEqual(["25 дропсов", "50 дропсов"]);
    expect(betKeyboard[2]).toEqual([{ text: "Назад", callback_data: "menu:back" }]);
    expect(
      flatButtons(t.photos[0].reply_markup).filter((b) => typeof b.drops_payment_id === "string"),
    ).toHaveLength(4);

    const payment = t.created.find((p) => p.amount === 10)!;
    const paymentId = payment.id as string;
    await t.controller.handleUpdate({
      drops_payment: { id: paymentId, status: "paid", payload: payment.payload },
    } as any);
    expect(t.cancelled).not.toContain(paymentId);
    expect(t.cancelled).toHaveLength(3);
    expect(t.ledger.recordStake).toHaveBeenCalledWith("crash", 10, paymentId, "user");

    const session = sessionOf(t.controller, gameId);
    expect(session.phase).toBe("flying");
    expect(session.crashPoint).toBeCloseTo(5, 12);
    expect(session.multiplier).toBe(1);

    const startKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(startKeyboard).toEqual([
      [{ text: "Забрать 10 дропсов", callback_data: `cr:cash:${gameId}` }],
    ]);

    // Tick 1.5s: frames at 300/600/900/1200/1500; at 1.5s multiplier is 1.82.
    await t.time.advance(1500);
    expect(t.edits.length).toBeGreaterThanOrEqual(5);
    const lastKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(lastKeyboard).toEqual([
      [{ text: "Забрать 18 дропсов", callback_data: `cr:cash:${gameId}` }],
    ]);

    const cashCtx = makeCtx(`cr:cash:${gameId}`);
    await t.controller.handleCallback(cashCtx);
    expect(cashCtx.answer).toHaveBeenCalledWith("Забрано 18 дропсов (×1,82)", {});

    expect(session.phase).toBe("done");
    expect(session.result).toBe("cashout");
    expect(session.cashedOutMultiplier).toBe(1.82);
    expect(session.payout).toBe(18);
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0]).toMatchObject({
      chat_id: "chat",
      amount: 18,
      idempotency_key: `crash:${gameId}:round:1:payout`,
    });
    expect(t.ledger.recordPayout).toHaveBeenCalledWith(
      "crash",
      18,
      `crash:${gameId}:round:1:payout`,
      "user",
    );
    const doneKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(doneKeyboard).toEqual([
      [{ text: "Играть ещё", callback_data: `cr:again:${gameId}` }],
    ]);

    // Even after the old crash time passes, nothing overwrites the cashout.
    const editsAfterCashout = t.edits.length;
    await t.time.advance(5000);
    await t.controller.waitForIdle(gameId);
    expect(session.phase).toBe("done");
    expect(session.result).toBe("cashout");
    expect(t.edits.length).toBe(editsAfterCashout);
    expect(t.ledger.recordPayout).toHaveBeenCalledTimes(1);

    // Play again resets the round and prepares new stake payments.
    const createdBefore = t.created.length;
    await t.controller.handleCallback(makeCtx(`cr:again:${gameId}`));
    expect(session.phase).toBe("bet");
    expect(t.created.length).toBe(createdBefore + 4);
    expect(t.created.slice(createdBefore).every((p) => p.payload.game === "crash")).toBe(true);
  });

  it("crashes at the crash point, reveals it and pays nothing", async () => {
    // rng 0.5 -> crash point 1.96, crash time ~1682.9ms.
    const t = setup(() => 0.5);
    await t.controller.start("chat", "user");
    const payment = t.created.find((p) => p.amount === 25)!;
    const gameId = payment.payload.gameId as string;

    await t.controller.handleUpdate({
      drops_payment: { id: "pay-25-crash", status: "paid", payload: payment.payload },
    } as any);
    const session = sessionOf(t.controller, gameId);
    expect(session.crashPoint).toBeCloseTo(1.96, 12);
    expect(session.phase).toBe("flying");

    await t.time.advance(2000);
    await t.controller.waitForIdle(gameId);

    expect(session.phase).toBe("done");
    expect(session.result).toBe("crash");
    expect(session.payout).toBe(0);
    expect(session.multiplier).toBeCloseTo(1.96, 12);
    expect(t.transfers).toHaveLength(0);
    expect(t.ledger.recordPayout).not.toHaveBeenCalled();

    const doneKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(doneKeyboard).toEqual([
      [{ text: "Играть ещё", callback_data: `cr:again:${gameId}` }],
    ]);

    // Pressing cash after the crash is rejected and does not pay.
    const lateCtx = makeCtx(`cr:cash:${gameId}`);
    await t.controller.handleCallback(lateCtx);
    expect(lateCtx.answer).toHaveBeenCalledWith("Раунд уже окончен", {});
    expect(t.transfers).toHaveLength(0);
  });

  it("rejects a cashout click after the crash time even before the next tick", async () => {
    const t = setup(() => 0.5);
    await t.controller.start("chat", "user");
    const payment = t.created.find((p) => p.amount === 10)!;
    const gameId = payment.payload.gameId as string;

    await t.controller.handleUpdate({
      drops_payment: { id: "pay-10-late", status: "paid", payload: payment.payload },
    } as any);
    const session = sessionOf(t.controller, gameId);
    // Move the clock past the crash without firing the pending frame timer.
    t.time.jump(1700);

    const lateCtx = makeCtx(`cr:cash:${gameId}`);
    await t.controller.handleCallback(lateCtx);
    expect(lateCtx.answer).toHaveBeenCalledWith(
      "💥 Ракета взорвалась — ставка сгорела",
      { show_alert: true },
    );
    expect(session.phase).toBe("done");
    expect(session.result).toBe("crash");
    expect(session.payout).toBe(0);
    expect(t.transfers).toHaveLength(0);
    await t.time.advance(300);
    await t.controller.waitForIdle(gameId);
  });
});
