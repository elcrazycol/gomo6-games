import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import { PaymentRegistry } from "../../core/payments";
import { DiceController } from "./controller";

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

describe("dice controller direct-payment flow", () => {
  it("puts drops_payment_id on stake buttons and starts the round after a paid update", async () => {
    const created: Array<Record<string, any>> = [];
    const cancelled: string[] = [];
    const transfers: Array<Record<string, any>> = [];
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
    const controller = new DiceController(bot, config, new PaymentRegistry(bot), ledger);
    await controller.start("chat", "user");

    expect(created).toHaveLength(4);
    expect(created.every((p) => p.payload.game === "dice")).toBe(true);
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
        payload: { game: "dice", gameId, stake: 10 },
      },
    } as any);

    // Other stake requests are cancelled once the player pays.
    expect(cancelled.sort()).toEqual(["pay-25", "pay-5", "pay-50"]);
    expect(ledger.recordStake).toHaveBeenCalledWith("dice", 10, "pay-10", "user");
    const pickButtons = (edits.at(-1)!.reply_markup.inline_keyboard as any[][]).flat();
    expect(pickButtons.map((b) => b.callback_data)).toEqual([
      `dc:low:${gameId}`,
      `dc:high:${gameId}`,
      `dc:seven:${gameId}`,
    ]);
    expect(pickButtons.map((b) => b.text)).toEqual([
      "Меньше 7 ×2,35",
      "Больше 7 ×2,35",
      "Ровно 7 ×5,88",
    ]);

    // Deterministically roll 3 + 4 = 7, then pick "exactly 7".
    const rng = vi.spyOn(Math, "random").mockReturnValueOnce(0.4).mockReturnValueOnce(0.5);
    const answer = vi.fn().mockResolvedValue(true);
    const handled = await controller.handleCallback({
      data: `dc:seven:${gameId}`,
      chatId: "chat",
      from: { id: "user" },
      answer,
    } as any);
    rng.mockRestore();

    expect(handled).toBe(true);
    expect(transfers).toHaveLength(1);
    expect(transfers[0]).toMatchObject({ chat_id: "chat", amount: 58 });
    expect(transfers[0].idempotency_key).toBe(`dice:${gameId}:round:1:payout`);
    expect(ledger.recordPayout).toHaveBeenCalledWith(
      "dice",
      58,
      `dice:${gameId}:round:1:payout`,
      "user",
    );
    const againButtons = (edits.at(-1)!.reply_markup.inline_keyboard as any[][]).flat();
    expect(againButtons[0]).toMatchObject({ callback_data: `dc:again:${gameId}` });
  });
});
