import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import { PaymentRegistry } from "../../core/payments";
import { PlinkoController, PLINKO_ANIMATION_STEPS } from "./controller";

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
  controller: PlinkoController;
  created: Array<Record<string, any>>;
  cancelled: string[];
  transfers: Array<Record<string, any>>;
  photos: Array<Record<string, any>>;
  edits: Array<Record<string, any>>;
  ledger: { recordStake: ReturnType<typeof vi.fn>; recordPayout: ReturnType<typeof vi.fn> };
}

function setup(rng: () => number, delayMs = 0): Setup {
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
  const controller = new PlinkoController(
    bot,
    config,
    new PaymentRegistry(bot),
    ledger,
    rng,
    delayMs,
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

function sessionOf(controller: PlinkoController, gameId: string): any {
  return (controller as any).sessions.get(gameId);
}

function alternatingRng(): () => number {
  const values = [0.9, 0.1];
  let i = 0;
  return () => values[i++ % 2];
}

describe("plinko controller", () => {
  it("changes risk, plays a multi-frame drop animation and pays out the center bucket", async () => {
    const t = setup(alternatingRng(), 30);
    await t.controller.start("chat", "user");

    expect(t.created).toHaveLength(4);
    expect(t.created.every((p) => p.payload.game === "plinko")).toBe(true);
    expect(t.created.every((p) => p.payload.risk === "medium")).toBe(true);
    const gameId = t.created[0].payload.gameId as string;

    const betKeyboard = t.photos[0].reply_markup.inline_keyboard as any[][];
    expect(betKeyboard[0].map((b) => b.callback_data)).toEqual([
      `pl:risk:${gameId}:low`,
      `pl:risk:${gameId}:medium`,
      `pl:risk:${gameId}:high`,
    ]);
    expect(betKeyboard[0].map((b) => b.text)).toEqual(["Низкий", "Средний ✓", "Высокий"]);
    expect(
      flatButtons(t.photos[0].reply_markup).filter((b) => typeof b.drops_payment_id === "string"),
    ).toHaveLength(4);
    expect(betKeyboard.at(-1)).toEqual([{ text: "Назад", callback_data: "menu:back" }]);

    // Switch risk to low: old pending payments are cancelled and re-created.
    const oldIds = t.created.map((p) => p.id as string);
    await t.controller.handleCallback(makeCtx(`pl:risk:${gameId}:low`));
    expect(t.cancelled.sort()).toEqual(oldIds.sort());
    const afterRisk = t.created.slice(4);
    expect(afterRisk).toHaveLength(4);
    expect(afterRisk.every((p) => p.payload.risk === "low")).toBe(true);
    const riskKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(riskKeyboard[0][0].text).toBe("Низкий ✓");

    // Pay 10 drops on low risk. Alternating rng lands in bucket 6 (center):
    // multiplier 0.46 -> floor(10 * 0.46) = 4 drops.
    const payment = afterRisk.find((p) => p.amount === 10)!;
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
    expect(t.ledger.recordStake).toHaveBeenCalledWith("plinko", 10, paymentId, "user");

    const session = sessionOf(t.controller, gameId);
    expect(session.phase).toBe("dropping");
    expect(session.steps).toEqual([1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0]);
    expect(session.bucket).toBe(6);
    expect(session.multiplier).toBeCloseTo(0.46, 12);
    expect(session.payout).toBe(4);
    expect(session.busy).toBe(true);

    // edits[0] is the risk-switch redraw; edits[1] is the first animation
    // frame, and the drop keyboard blocks further actions until landing.
    expect(t.edits).toHaveLength(2);
    const dropButtons = flatButtons(t.edits.at(-1)!.reply_markup);
    expect(dropButtons).toHaveLength(1);
    expect(dropButtons[0].callback_data).toBe(`pl:wait:${gameId}`);

    const busyCtx = makeCtx(`pl:wait:${gameId}`);
    await t.controller.handleCallback(busyCtx);
    expect(busyCtx.answer).toHaveBeenCalledWith("Шарик ещё катится — подожди…", {});

    await t.controller.waitForIdle(gameId);
    expect(session.phase).toBe("done");
    expect(session.busy).toBe(false);
    expect(session.payout).toBe(4);

    // Risk-switch redraw + frame 0 + six animation frames + result frame.
    expect(t.edits).toHaveLength(2 + PLINKO_ANIMATION_STEPS.length);
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0]).toMatchObject({
      chat_id: "chat",
      amount: 4,
      idempotency_key: `plinko:${gameId}:round:1:payout`,
    });
    expect(t.ledger.recordPayout).toHaveBeenCalledWith(
      "plinko",
      4,
      `plinko:${gameId}:round:1:payout`,
      "user",
    );
    const doneKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(doneKeyboard).toEqual([
      [{ text: "Играть ещё", callback_data: `pl:again:${gameId}` }],
    ]);

    // Play again keeps low risk and prepares new stake payments.
    const createdBefore = t.created.length;
    await t.controller.handleCallback(makeCtx(`pl:again:${gameId}`));
    expect(session.phase).toBe("bet");
    expect(session.risk).toBe("low");
    expect(t.created.length).toBe(createdBefore + 4);
    expect(t.created.slice(createdBefore).every((p) => p.payload.risk === "low")).toBe(true);
  });

  it("pays the edge jackpot on high risk and transfers it once", async () => {
    const t = setup(() => 0, 0);
    await t.controller.start("chat", "user");
    const gameId = t.created[0].payload.gameId as string;

    await t.controller.handleCallback(makeCtx(`pl:risk:${gameId}:high`));
    const payment = t.created
      .slice(4)
      .find((p) => p.amount === 10)!;
    expect(payment.payload.risk).toBe("high");

    await t.controller.handleUpdate({
      drops_payment: {
        id: payment.id,
        status: "paid",
        payload: payment.payload,
      },
    } as any);
    await t.controller.waitForIdle(gameId);

    const session = sessionOf(t.controller, gameId);
    expect(session.phase).toBe("done");
    expect(session.steps).toEqual(new Array(12).fill(0));
    expect(session.bucket).toBe(0);
    expect(session.multiplier).toBeCloseTo(172, 12);
    expect(session.payout).toBe(1720);
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0]).toMatchObject({
      amount: 1720,
      idempotency_key: `plinko:${gameId}:round:1:payout`,
    });
    expect(t.ledger.recordPayout).toHaveBeenCalledWith(
      "plinko",
      1720,
      `plinko:${gameId}:round:1:payout`,
      "user",
    );
    // Risk-switch redraw + the full multi-frame animation + result.
    expect(t.edits).toHaveLength(PLINKO_ANIMATION_STEPS.length + 2);
  });
});
