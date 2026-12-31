import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import { PaymentRegistry } from "../../core/payments";
import { MinesController } from "./controller";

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
  controller: MinesController;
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
  const controller = new MinesController(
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

function sessionOf(controller: MinesController, gameId: string): any {
  return (controller as any).sessions.get(gameId);
}

describe("mines controller", () => {
  it("changes difficulty, starts after payment, opens a safe cell and cashes out", async () => {
    const t = setup();
    await t.controller.start("chat", "user");

    expect(t.created).toHaveLength(4);
    expect(t.created.every((p) => p.payload.game === "mines")).toBe(true);
    expect(t.created.every((p) => p.payload.mines === 5)).toBe(true);
    const gameId = t.created[0].payload.gameId as string;

    const betKeyboard = t.photos[0].reply_markup.inline_keyboard as any[][];
    expect(betKeyboard[0].map((b) => b.callback_data)).toEqual([
      `ms:diff:${gameId}:3`,
      `ms:diff:${gameId}:5`,
      `ms:diff:${gameId}:7`,
    ]);
    expect(betKeyboard[0][1].text).toBe("Мин 5 ✓");
    expect(
      flatButtons(t.photos[0].reply_markup).filter((b) => typeof b.drops_payment_id === "string"),
    ).toHaveLength(4);
    expect(betKeyboard.at(-1)).toEqual([{ text: "Назад", callback_data: "menu:back" }]);

    // Switch difficulty to 3 mines: old pending payments are cancelled and
    // new ones are created with mines:3 in their payload.
    const oldIds = t.created.map((p) => p.id as string);
    await t.controller.handleCallback(makeCtx(`ms:diff:${gameId}:3`));
    expect(t.cancelled.sort()).toEqual(oldIds.sort());
    const afterDiff = t.created.slice(4);
    expect(afterDiff).toHaveLength(4);
    expect(afterDiff.every((p) => p.payload.mines === 3)).toBe(true);
    const diffKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(diffKeyboard[0][0].text).toBe("Мин 3 ✓");

    // Pay for a 10-drop stake at 3 mines.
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
    // Remaining pending stake requests are cancelled; the paid one is not.
    expect(t.cancelled).not.toContain(paymentId);
    expect(t.cancelled).toHaveLength(3);
    expect(t.ledger.recordStake).toHaveBeenCalledWith("mines", 10, paymentId, "user");

    const session = sessionOf(t.controller, gameId);
    expect(session.phase).toBe("player");
    expect(session.stake).toBe(10);
    expect(session.mines).toBe(3);
    expect(session.mineCells).toEqual([1, 2, 3]);

    const gridKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(gridKeyboard).toHaveLength(5);
    expect(gridKeyboard[0][0]).toMatchObject({
      text: "?",
      callback_data: `ms:open:${gameId}:0`,
    });

    // Open safe cell 0: 0.98 / (22/25) ≈ 1.1136 → cashout 11 drops.
    const openCtx = makeCtx(`ms:open:${gameId}:0`);
    await t.controller.handleCallback(openCtx);
    expect(openCtx.answer).toHaveBeenCalledWith(expect.stringContaining("Безопасно"), {});
    expect(session.opened).toEqual([0]);
    const afterOpen = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(afterOpen).toHaveLength(6);
    expect(afterOpen[5][0]).toMatchObject({
      text: "Забрать 11 дропсов",
      callback_data: `ms:cash:${gameId}`,
    });

    // Cash out.
    const cashCtx = makeCtx(`ms:cash:${gameId}`);
    await t.controller.handleCallback(cashCtx);
    expect(cashCtx.answer).toHaveBeenCalledWith("Забрано 11 дропсов", {});
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0]).toMatchObject({
      chat_id: "chat",
      amount: 11,
      idempotency_key: `mines:${gameId}:round:1:payout`,
    });
    expect(t.ledger.recordPayout).toHaveBeenCalledWith(
      "mines",
      11,
      `mines:${gameId}:round:1:payout`,
      "user",
    );
    expect(session.phase).toBe("done");
    expect(session.result).toBe("cashout");
    expect(session.payout).toBe(11);
    const doneKeyboard = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(doneKeyboard.at(-1)![0]).toMatchObject({
      text: "Играть ещё",
      callback_data: `ms:again:${gameId}`,
    });
    // After cashing out all mine positions are revealed too.
    expect(doneKeyboard[0][0].text).toBe("✓");
    expect(doneKeyboard[0][1].text).toBe("💣");
    expect(doneKeyboard[0][2].text).toBe("💣");
    expect(doneKeyboard[0][3].text).toBe("💣");
    expect(doneKeyboard[0][4].text).toBe("?");

    // Play again keeps the chosen difficulty and prepares new stake payments.
    const createdBefore = t.created.length;
    await t.controller.handleCallback(makeCtx(`ms:again:${gameId}`));
    expect(session.phase).toBe("bet");
    expect(session.mines).toBe(3);
    expect(t.created.length).toBe(createdBefore + 4);
    expect(t.created.slice(createdBefore).every((p) => p.payload.mines === 3)).toBe(true);
  });

  it("busts on a mine, reveals mines and records no payout", async () => {
    const t = setup();
    await t.controller.start("chat", "user");
    const payment = t.created.find((p) => p.amount === 10)!;
    const gameId = payment.payload.gameId as string;

    await t.controller.handleUpdate({
      drops_payment: {
        id: "pay-10-bust",
        status: "paid",
        payload: { ...payment.payload, mines: 3 },
      },
    } as any);
    const session = sessionOf(t.controller, gameId);
    expect(session.mineCells).toEqual([1, 2, 3]);

    const openCtx = makeCtx(`ms:open:${gameId}:1`);
    await t.controller.handleCallback(openCtx);
    expect(openCtx.answer).toHaveBeenCalledWith(expect.stringContaining("Мина"), {});
    expect(session.phase).toBe("done");
    expect(session.result).toBe("lose");
    expect(session.payout).toBe(0);
    expect(session.hitCell).toBe(1);
    expect(t.transfers).toHaveLength(0);
    expect(t.ledger.recordPayout).not.toHaveBeenCalled();

    const doneGrid = t.edits.at(-1)!.reply_markup.inline_keyboard as any[][];
    expect(doneGrid[0][1].text).toBe("💥");
    expect(doneGrid[0][2].text).toBe("💣");
    expect(doneGrid[0][3].text).toBe("💣");
    expect(doneGrid[0][0].text).toBe("?");
    expect(doneGrid.at(-1)![0]).toMatchObject({ callback_data: `ms:again:${gameId}` });
  });

  it("auto-cashes out when the last safe cell is opened", async () => {
    const t = setup();
    await t.controller.start("chat", "user");
    const payment = t.created.find((p) => p.amount === 10)!;
    const gameId = payment.payload.gameId as string;

    // 24 mines leaves exactly one safe cell (index 0 with rng() = 0).
    await t.controller.handleUpdate({
      drops_payment: {
        id: "pay-10-clear",
        status: "paid",
        payload: { ...payment.payload, mines: 24 },
      },
    } as any);
    const session = sessionOf(t.controller, gameId);
    expect(session.mineCells).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));

    const openCtx = makeCtx(`ms:open:${gameId}:0`);
    await t.controller.handleCallback(openCtx);
    expect(openCtx.answer).toHaveBeenCalledWith(expect.stringContaining("Поле очищено"), {});
    // 0.98 / (1/25) = 24.5 → floor(10 * 24.5) = 245 drops.
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0]).toMatchObject({
      amount: 245,
      idempotency_key: `mines:${gameId}:round:1:payout`,
    });
    expect(t.ledger.recordPayout).toHaveBeenCalledWith(
      "mines",
      245,
      `mines:${gameId}:round:1:payout`,
      "user",
    );
    expect(session.phase).toBe("done");
    expect(session.result).toBe("cashout");
    expect(session.payout).toBe(245);
  });
});
