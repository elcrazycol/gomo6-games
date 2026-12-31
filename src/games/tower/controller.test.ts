import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import { PaymentRegistry } from "../../core/payments";
import { TowerController } from "./controller";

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
  controller: TowerController;
  created: Array<Record<string, any>>;
  cancelled: string[];
  transfers: Array<Record<string, any>>;
  photos: Array<Record<string, any>>;
  edits: Array<Record<string, any>>;
  ledger: { recordStake: ReturnType<typeof vi.fn>; recordPayout: ReturnType<typeof vi.fn> };
}

function setup(): Setup {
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
  const controller = new TowerController(
    bot,
    config,
    new PaymentRegistry(bot),
    ledger,
    () => 0,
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

function sessionOf(controller: TowerController, gameId: string): any {
  return (controller as any).sessions.get(gameId);
}

describe("tower controller", () => {
  it("changes preset, starts after payment, climbs a floor and cashes out", async () => {
    const t = setup();
    await t.controller.start("chat", "user");

    expect(t.created).toHaveLength(4);
    expect(t.created.every((p) => p.payload.game === "tower")).toBe(true);
    expect(t.created.every((p) => p.payload.preset === "medium")).toBe(true);
    const gameId = t.created[0].payload.gameId as string;

    const betKeyboard = t.photos[0].reply_markup.inline_keyboard as any[][];
    expect(betKeyboard[0].map((b) => b.callback_data)).toEqual([
      `tw:diff:${gameId}:easy`,
      `tw:diff:${gameId}:medium`,
      `tw:diff:${gameId}:hard`,
    ]);
    expect(betKeyboard[0][1].text).toBe("Средне ✓");
    expect(
      flatButtons(t.photos[0].reply_markup).filter((b) => typeof b.drops_payment_id === "string"),
    ).toHaveLength(4);
    expect(betKeyboard.at(-1)).toEqual([{ text: "Назад", callback_data: "menu:back" }]);

    // Switch to easy: old pending payments are cancelled and new ones carry preset=easy.
    const oldIds = t.created.map((p) => p.id as string);
    await t.controller.handleCallback(makeCtx(`tw:diff:${gameId}:easy`));
    expect(t.cancelled.sort()).toEqual(oldIds.sort());
    const afterDiff = t.created.slice(4);
    expect(afterDiff).toHaveLength(4);
    expect(afterDiff.every((p) => p.payload.preset === "easy")).toBe(true);
    const diffKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(diffKeyboard[0][0].text).toBe("Легко ✓");

    // Pay for a 10-drop stake on easy.
    const payment = afterDiff.find((p) => p.amount === 10)!;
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
    expect(t.ledger.recordStake).toHaveBeenCalledWith("tower", 10, paymentId, "user");

    const session = sessionOf(t.controller, gameId);
    expect(session.phase).toBe("player");
    expect(session.stake).toBe(10);
    expect(session.preset).toBe("easy");
    expect(session.traps).toHaveLength(8);
    // With rng() = 0 every easy floor has its trap on door index 1.
    expect(session.traps.every((floor: number[]) => floor.length === 1 && floor[0] === 1)).toBe(
      true,
    );

    let playerKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(playerKeyboard).toHaveLength(1);
    expect(playerKeyboard[0].map((b: any) => b.callback_data)).toEqual([
      `tw:door:${gameId}:0`,
      `tw:door:${gameId}:1`,
      `tw:door:${gameId}:2`,
    ]);
    expect(playerKeyboard[0][0].text).toBe("Дверь 1");

    // Open safe door 0 on floor 1: 0.98 / (2/3) = 1.47 → payout 14 drops.
    const doorCtx = makeCtx(`tw:door:${gameId}:0`);
    await t.controller.handleCallback(doorCtx);
    expect(doorCtx.answer).toHaveBeenCalledWith(expect.stringContaining("Этаж 1 пройден"), {});
    expect(session.opened).toEqual([0]);
    playerKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(playerKeyboard).toHaveLength(2);
    expect(playerKeyboard[1][0]).toMatchObject({
      text: "Забрать 14 дропсов",
      callback_data: `tw:cash:${gameId}`,
    });

    // Cash out.
    const cashCtx = makeCtx(`tw:cash:${gameId}`);
    await t.controller.handleCallback(cashCtx);
    expect(cashCtx.answer).toHaveBeenCalledWith("Забрано 14 дропсов", {});
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0]).toMatchObject({
      chat_id: "chat",
      amount: 14,
      idempotency_key: `tower:${gameId}:round:1:payout`,
    });
    expect(t.ledger.recordPayout).toHaveBeenCalledWith(
      "tower",
      14,
      `tower:${gameId}:round:1:payout`,
      "user",
    );
    expect(session.phase).toBe("done");
    expect(session.result).toBe("cashout");
    expect(session.payout).toBe(14);
    const doneKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(doneKeyboard.at(-1)![0]).toMatchObject({
      text: "Играть ещё",
      callback_data: `tw:again:${gameId}`,
    });

    // Play again keeps the chosen preset and prepares new payments.
    const createdBefore = t.created.length;
    await t.controller.handleCallback(makeCtx(`tw:again:${gameId}`));
    expect(session.phase).toBe("bet");
    expect(session.preset).toBe("easy");
    expect(t.created.length).toBe(createdBefore + 4);
    expect(t.created.slice(createdBefore).every((p) => p.payload.preset === "easy")).toBe(true);
  });

  it("busts on a trap and reveals the loss without paying out", async () => {
    const t = setup();
    await t.controller.start("chat", "user");
    const payment = t.created.find((p) => p.amount === 10)!;
    const gameId = payment.payload.gameId as string;

    await t.controller.handleUpdate({
      drops_payment: {
        id: "pay-10-bust",
        status: "paid",
        payload: { ...payment.payload, preset: "hard" },
      },
    } as any);
    const session = sessionOf(t.controller, gameId);
    // With rng() = 0 hard floors have traps on doors 1 and 2, door 0 is safe.
    expect(session.traps).toHaveLength(5);
    expect(session.traps.every((floor: number[]) => floor.join(",") === "1,2")).toBe(true);

    await t.controller.handleCallback(makeCtx(`tw:door:${gameId}:0`));
    expect(session.opened).toEqual([0]);
    // floor 1 multiplier: 0.98 / (1/3) = 2.94 → 29 drops on a 10 stake.
    let playerKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(playerKeyboard[1][0].text).toBe("Забрать 29 дропсов");

    const bustCtx = makeCtx(`tw:door:${gameId}:1`);
    await t.controller.handleCallback(bustCtx);
    expect(bustCtx.answer).toHaveBeenCalledWith(expect.stringContaining("Ловушка"), {});
    expect(session.phase).toBe("done");
    expect(session.result).toBe("lose");
    expect(session.payout).toBe(0);
    expect(session.hitFloor).toBe(1);
    expect(session.hitDoor).toBe(1);
    expect(t.transfers).toHaveLength(0);
    expect(t.ledger.recordPayout).not.toHaveBeenCalled();

    const doneKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(doneKeyboard).toHaveLength(1);
    expect(doneKeyboard[0][0]).toMatchObject({ callback_data: `tw:again:${gameId}` });
  });

  it("auto-cashes out when the top floor is cleared", async () => {
    const t = setup();
    await t.controller.start("chat", "user");
    const payment = t.created.find((p) => p.amount === 10)!;
    const gameId = payment.payload.gameId as string;

    await t.controller.handleUpdate({
      drops_payment: {
        id: "pay-10-clear",
        status: "paid",
        payload: { ...payment.payload, preset: "easy" },
      },
    } as any);
    const session = sessionOf(t.controller, gameId);
    expect(session.traps).toHaveLength(8);

    for (let floor = 0; floor < 8; floor++) {
      const ctx = makeCtx(`tw:door:${gameId}:0`);
      await t.controller.handleCallback(ctx);
      if (floor < 7) {
        expect(session.phase).toBe("player");
        expect(session.opened).toHaveLength(floor + 1);
      } else {
        expect(ctx.answer).toHaveBeenCalledWith(expect.stringContaining("Башня пройдена"), {});
      }
    }

    // 0.98 * (3/2)^8 * 10 = 251.16... → 251 drops.
    expect(session.phase).toBe("done");
    expect(session.result).toBe("cashout");
    expect(session.payout).toBe(251);
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0]).toMatchObject({
      amount: 251,
      idempotency_key: `tower:${gameId}:round:1:payout`,
    });
    expect(t.ledger.recordPayout).toHaveBeenCalledWith(
      "tower",
      251,
      `tower:${gameId}:round:1:payout`,
      "user",
    );
  });
});
