import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import { PaymentRegistry } from "../../core/payments";
import { PokerController } from "./controller";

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

describe("poker controller direct-payment flow", () => {
  it("creates stake payment buttons, deals after paid, toggles holds and draws", async () => {
    const created: Array<Record<string, any>> = [];
    const cancelled: string[] = [];
    const photos: Array<Record<string, any>> = [];
    const edits: Array<Record<string, any>> = [];

    const bot = {
      getDropsBalance: vi.fn().mockResolvedValue({ drops: 1000, currency: "drops" }),
      createDropsPayment: vi.fn(async (params: Record<string, any>) => {
        created.push(params);
        return { id: `pay-${params.amount}`, amount: params.amount };
      }),
      cancelDropsPayment: vi.fn(async ({ payment_id }: { payment_id: string }) => {
        cancelled.push(payment_id);
        return { id: payment_id };
      }),
      transferDrops: vi.fn(async () => ({ id: "payout" })),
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
    const controller = new PokerController(bot, config, new PaymentRegistry(bot), ledger);
    await controller.start("chat", "user");

    expect(created).toHaveLength(4);
    expect(created.every((p) => p.payload.game === "poker")).toBe(true);
    const betRows = photos[0].reply_markup.inline_keyboard as any[][];
    expect(betRows.at(-1)).toEqual([{ text: "Назад", callback_data: "menu:back" }]);
    const betButtons = betRows
      .flat()
      .filter((b) => typeof b.drops_payment_id === "string");
    expect(betButtons.map((b) => b.text)).toEqual(["5 дропсов", "10 дропсов", "25 дропсов", "50 дропсов"]);
    expect(betButtons.every((b) => !b.callback_data)).toBe(true);

    const gameId = created.find((p) => p.amount === 10)!.payload.gameId as string;
    await controller.handleUpdate({
      drops_payment: {
        id: "pay-10",
        status: "paid",
        payload: { game: "poker", gameId, stake: 10 },
      },
    } as any);

    expect(cancelled.sort()).toEqual(["pay-25", "pay-5", "pay-50"]);
    expect(ledger.recordStake).toHaveBeenCalledWith("poker", 10, "pay-10", "user");
    const drawKeyboard = edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(drawKeyboard[0]).toHaveLength(5);
    expect(drawKeyboard[0].map((b) => b).every((b) => b.callback_data.startsWith(`pk:hold:${gameId}:`))).toBe(true);
    expect(drawKeyboard[0].map((b) => b.text)).toEqual(["1", "2", "3", "4", "5"]);
    expect(drawKeyboard[1][0]).toMatchObject({ callback_data: `pk:draw:${gameId}`, text: "Заменить" });

    const answer = vi.fn().mockResolvedValue(true);
    const ctx = { data: `pk:hold:${gameId}:0`, chatId: "chat", from: { id: "user" }, answer } as any;
    await controller.handleCallback(ctx);
    const heldKeyboard = edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(heldKeyboard[0][0].text).toBe("1 ✓");

    await controller.handleCallback({ ...ctx, data: `pk:draw:${gameId}` });
    const doneKeyboard = (edits.at(-1)!.reply_markup.inline_keyboard as any[][]).flat();
    expect(doneKeyboard[0]).toMatchObject({ callback_data: `pk:again:${gameId}` });
  });
});
