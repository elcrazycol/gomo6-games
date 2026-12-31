import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import { PaymentRegistry } from "../../core/payments";
import { LimboController } from "./controller";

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

interface Setup {
  controller: LimboController;
  created: Array<Record<string, any>>;
  cancelled: string[];
  transfers: Array<Record<string, any>>;
  photos: Array<Record<string, any>>;
  edits: Array<Record<string, any>>;
  ledger: { recordStake: ReturnType<typeof vi.fn>; recordPayout: ReturnType<typeof vi.fn> };
}

function setup(rng: () => number): Setup {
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
  const controller = new LimboController(
    bot,
    config,
    new PaymentRegistry(bot),
    ledger,
    rng,
  );
  return { controller, created, cancelled, transfers, photos, edits, ledger };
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

function sessionOf(controller: LimboController, gameId: string): any {
  return (controller as any).sessions.get(gameId);
}

describe("limbo controller", () => {
  it("changes target, wins at the chosen multiplier, pays out and plays again", async () => {
    // rng 0.9 -> roll = 0.98 / 0.1 = 9.8, so a x5 target wins.
    const t = setup(() => 0.9);
    await t.controller.start("chat", "user");

    expect(t.created).toHaveLength(4);
    expect(t.created.every((p) => p.payload.game === "limbo")).toBe(true);
    expect(t.created.every((p) => p.payload.target === 2)).toBe(true);
    const gameId = t.created[0].payload.gameId as string;

    const betKeyboard = t.photos[0].reply_markup.inline_keyboard as any[][];
    expect(betKeyboard).toHaveLength(5);
    expect(betKeyboard[0].map((b) => b.text)).toEqual(["×1.5", "×2 ✓", "×3", "×5"]);
    expect(betKeyboard[1].map((b) => b.text)).toEqual(["×10", "×25", "×50", "×100"]);
    expect(betKeyboard[0].map((b) => b.callback_data)).toEqual([
      `lb:target:${gameId}:0`,
      `lb:target:${gameId}:1`,
      `lb:target:${gameId}:2`,
      `lb:target:${gameId}:3`,
    ]);
    expect(betKeyboard[2].map((b) => b.text)).toEqual(["5 дропсов", "10 дропсов"]);
    expect(betKeyboard[3].map((b) => b.text)).toEqual(["25 дропсов", "50 дропсов"]);
    expect(betKeyboard.at(-1)).toEqual([{ text: "Назад", callback_data: "menu:back" }]);
    expect(
      flatButtons(t.photos[0].reply_markup).filter((b) => typeof b.drops_payment_id === "string"),
    ).toHaveLength(4);

    // Switch target to x5 (index 3): old pending payments are cancelled and
    // new ones are created with target 5 in the payload.
    const oldIds = t.created.map((p) => p.id as string);
    const switchCtx = makeCtx(`lb:target:${gameId}:3`);
    await t.controller.handleCallback(switchCtx);
    expect(switchCtx.answer).toHaveBeenCalledWith(expect.stringContaining("Цель ×5"), {});
    expect(t.cancelled.sort()).toEqual(oldIds.sort());
    const afterSwitch = t.created.slice(4);
    expect(afterSwitch).toHaveLength(4);
    expect(afterSwitch.every((p) => p.payload.target === 5)).toBe(true);
    const targetKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(targetKeyboard[0][3].text).toBe("×5 ✓");

    // Pay 10 drops on x5.
    const payment = afterSwitch.find((p) => p.amount === 10)!;
    const paymentId = payment.id as string;
    t.cancelled.length = 0;
    await t.controller.handleUpdate({
      drops_payment: {
        id: paymentId,
        status: "paid",
        payload: payment.payload,
      },
    } as any);
    expect(t.cancelled).not.toContain(paymentId);
    expect(t.cancelled).toHaveLength(3);
    expect(t.ledger.recordStake).toHaveBeenCalledWith("limbo", 10, paymentId, "user");

    const session = sessionOf(t.controller, gameId);
    expect(session.phase).toBe("done");
    expect(session.stake).toBe(10);
    expect(session.target).toBe(5);
    expect(session.roll).toBeCloseTo(9.8, 12);
    expect(session.win).toBe(true);
    expect(session.payout).toBe(50);

    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0]).toMatchObject({
      chat_id: "chat",
      amount: 50,
      idempotency_key: `limbo:${gameId}:round:1:payout`,
    });
    expect(t.ledger.recordPayout).toHaveBeenCalledWith(
      "limbo",
      50,
      `limbo:${gameId}:round:1:payout`,
      "user",
    );
    const doneKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(doneKeyboard).toEqual([
      [{ text: "Играть ещё", callback_data: `lb:again:${gameId}` }],
    ]);

    // Play again keeps the chosen target and prepares new stake payments.
    const createdBefore = t.created.length;
    await t.controller.handleCallback(makeCtx(`lb:again:${gameId}`));
    expect(session.phase).toBe("bet");
    expect(session.target).toBe(5);
    expect(t.created.length).toBe(createdBefore + 4);
    expect(t.created.slice(createdBefore).every((p) => p.payload.target === 5)).toBe(true);
  });

  it("loses when the roll is below the target and records no payout", async () => {
    // rng 0.5 -> roll = 0.98 / 0.5 = 1.96 < 2.
    const t = setup(() => 0.5);
    await t.controller.start("chat", "user");
    const payment = t.created.find((p) => p.amount === 10)!;
    const gameId = payment.payload.gameId as string;

    await t.controller.handleUpdate({
      drops_payment: {
        id: "pay-10-lose",
        status: "paid",
        payload: payment.payload,
      },
    } as any);

    const session = sessionOf(t.controller, gameId);
    expect(session.phase).toBe("done");
    expect(session.target).toBe(2);
    expect(session.roll).toBeCloseTo(1.96, 12);
    expect(session.win).toBe(false);
    expect(session.payout).toBe(0);
    expect(t.transfers).toHaveLength(0);
    expect(t.ledger.recordPayout).not.toHaveBeenCalled();

    const doneKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(doneKeyboard).toEqual([
      [{ text: "Играть ещё", callback_data: `lb:again:${gameId}` }],
    ]);
  });
});
