import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import { PaymentRegistry } from "../../core/payments";
import type { Card } from "../deck";
import { BaccaratController } from "./controller";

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

const card = (rank: number): Card => ({ rank, suit: 0 });

/** Cards are drawn from the end of the shoe (pop). */
const shoeFor = (...drawOrder: Card[]): Card[] => [...drawOrder].reverse();

interface Setup {
  controller: BaccaratController;
  created: Array<Record<string, any>>;
  cancelled: string[];
  transfers: Array<Record<string, any>>;
  photos: Array<Record<string, any>>;
  edits: Array<Record<string, any>>;
  ledger: { recordStake: ReturnType<typeof vi.fn>; recordPayout: ReturnType<typeof vi.fn> };
  setDeck: (cards: Card[]) => void;
}

function setup(): Setup {
  const created: Array<Record<string, any>> = [];
  const cancelled: string[] = [];
  const transfers: Array<Record<string, any>> = [];
  const photos: Array<Record<string, any>> = [];
  const edits: Array<Record<string, any>> = [];
  let deck: Card[] = [];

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
  const controller = new BaccaratController(
    bot,
    config,
    new PaymentRegistry(bot),
    ledger,
    () => deck,
  );
  return {
    controller,
    created,
    cancelled,
    transfers,
    photos,
    edits,
    ledger,
    setDeck: (cards) => {
      deck = cards;
    },
  };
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

function sessionOf(controller: BaccaratController, gameId: string): any {
  return (controller as any).sessions.get(gameId);
}

describe("baccarat controller", () => {
  it("switches the bet, deals after payment and pays Banker with 5% commission", async () => {
    const t = setup();
    await t.controller.start("chat", "user");

    expect(t.created).toHaveLength(4);
    expect(t.created.every((p) => p.payload.game === "baccarat")).toBe(true);
    expect(t.created.every((p) => p.payload.bet === "player")).toBe(true);
    const gameId = t.created[0].payload.gameId as string;

    const betKeyboard = t.photos[0].reply_markup.inline_keyboard as any[][];
    expect(betKeyboard[0].map((b) => b.callback_data)).toEqual([
      `bc:bet:${gameId}:player`,
      `bc:bet:${gameId}:banker`,
      `bc:bet:${gameId}:tie`,
    ]);
    expect(betKeyboard[0][0].text).toBe("Игрок ✓");
    expect(
      flatButtons(t.photos[0].reply_markup).filter((b) => typeof b.drops_payment_id === "string"),
    ).toHaveLength(4);
    expect(betKeyboard.at(-1)).toEqual([{ text: "Назад", callback_data: "menu:back" }]);

    // Switch to Banker: old pending payments are cancelled, new carry bet:banker.
    const oldIds = t.created.map((p) => p.id as string);
    await t.controller.handleCallback(makeCtx(`bc:bet:${gameId}:banker`));
    expect(t.cancelled.sort()).toEqual(oldIds.sort());
    const afterBet = t.created.slice(4);
    expect(afterBet).toHaveLength(4);
    expect(afterBet.every((p) => p.payload.bet === "banker")).toBe(true);
    const diffKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(diffKeyboard[0][1].text).toBe("Банкир ✓");

    // Player 2+3+K = 5 (draws), Banker 4+3 = 7 (stands) → Banker wins.
    t.setDeck(shoeFor(card(2), card(4), card(3), card(3), card(13)));
    const payment = afterBet.find((p) => p.amount === 10)!;
    await t.controller.handleUpdate({
      drops_payment: {
        id: payment.id,
        status: "paid",
        payload: payment.payload,
      },
    } as any);

    expect(t.ledger.recordStake).toHaveBeenCalledWith("baccarat", 10, payment.id, "user");
    const session = sessionOf(t.controller, gameId);
    expect(session.phase).toBe("done");
    expect(session.result).toBe("banker");
    expect(session.playerTotal).toBe(5);
    expect(session.bankerTotal).toBe(7);
    expect(session.bet).toBe("banker");

    // Banker 0.95:1 on 10 drops → floor(19.5) = 19.
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0]).toMatchObject({
      chat_id: "chat",
      amount: 19,
      idempotency_key: `baccarat:${gameId}:round:1:payout`,
    });
    expect(t.transfers[0].description).toContain("Бакара");
    expect(t.ledger.recordPayout).toHaveBeenCalledWith(
      "baccarat",
      19,
      `baccarat:${gameId}:round:1:payout`,
      "user",
    );
    const doneKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(doneKeyboard.at(-1)![0]).toMatchObject({
      text: "Играть ещё",
      callback_data: `bc:again:${gameId}`,
    });

    // Play again returns to betting and keeps the selected bet.
    const createdBefore = t.created.length;
    await t.controller.handleCallback(makeCtx(`bc:again:${gameId}`));
    expect(session.phase).toBe("bet");
    expect(session.bet).toBe("banker");
    expect(t.created.length).toBe(createdBefore + 4);
    expect(t.created.slice(createdBefore).every((p) => p.payload.bet === "banker")).toBe(true);
  });

  it("pays a Tie bet 8:1 on a natural tie", async () => {
    const t = setup();
    await t.controller.start("chat", "user");
    const gameId = t.created[0].payload.gameId as string;

    // Player 8 (8+K), Banker 8 (8+K) → natural tie, no third cards.
    t.setDeck(shoeFor(card(8), card(8), card(13), card(13)));
    await t.controller.handleUpdate({
      drops_payment: {
        id: "pay-tie",
        status: "paid",
        payload: { game: "baccarat", gameId, stake: 10, bet: "tie" },
      },
    } as any);
    expect(t.ledger.recordStake).toHaveBeenCalledWith("baccarat", 10, "pay-tie", "user");

    const session = sessionOf(t.controller, gameId);
    expect(session.result).toBe("tie");
    expect(session.natural).toBe(true);
    expect(session.player).toHaveLength(2);
    expect(session.banker).toHaveLength(2);
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0]).toMatchObject({
      amount: 90,
      idempotency_key: `baccarat:${gameId}:round:1:payout`,
    });
    expect(t.ledger.recordPayout).toHaveBeenCalledWith(
      "baccarat",
      90,
      `baccarat:${gameId}:round:1:payout`,
      "user",
    );
  });

  it("returns the stake on a Player push when the round ties", async () => {
    const t = setup();
    await t.controller.start("chat", "user");
    const gameId = t.created[0].payload.gameId as string;

    t.setDeck(shoeFor(card(8), card(8), card(13), card(13)));
    await t.controller.handleUpdate({
      drops_payment: {
        id: "pay-push",
        status: "paid",
        payload: { game: "baccarat", gameId, stake: 25, bet: "player" },
      },
    } as any);

    const session = sessionOf(t.controller, gameId);
    expect(session.result).toBe("tie");
    expect(session.payout).toBe(25);
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0].amount).toBe(25);
    expect(t.ledger.recordPayout).toHaveBeenCalledWith(
      "baccarat",
      25,
      `baccarat:${gameId}:round:1:payout`,
      "user",
    );
  });
});
