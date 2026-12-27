import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@gomo6/bot";
import type { GamesConfig } from "../config";
import { PaymentRegistry } from "../core/payments";
import { DonateController } from "./controller";
import { createDonateState, MS_PER_DAY, type DonateState } from "./engine";
import type { DonateStore } from "./store";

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

class MemoryStore implements DonateStore {
  saves = 0;
  constructor(public state: DonateState) {}
  load(): DonateState {
    return this.state;
  }
  save(state: DonateState): void {
    this.state = state;
    this.saves++;
  }
}

interface Setup {
  controller: DonateController;
  store: MemoryStore;
  bot: {
    getDropsBalance: ReturnType<typeof vi.fn>;
    createDropsPayment: ReturnType<typeof vi.fn>;
    cancelDropsPayment: ReturnType<typeof vi.fn>;
    transferDrops: ReturnType<typeof vi.fn>;
    sendMessage: ReturnType<typeof vi.fn>;
    editMessageText: ReturnType<typeof vi.fn>;
  };
  created: Array<Record<string, any>>;
  transfers: Array<Record<string, any>>;
  messages: Array<Record<string, any>>;
  edits: Array<Record<string, any>>;
  setNow: (value: number) => void;
  setBalance: (drops: number) => void;
}

function setup(): Setup {
  let now = 0;
  let balance = 1000;
  const created: Array<Record<string, any>> = [];
  const transfers: Array<Record<string, any>> = [];
  const messages: Array<Record<string, any>> = [];
  const edits: Array<Record<string, any>> = [];
  const bot = {
    getDropsBalance: vi.fn(async () => ({ drops: balance, currency: "drops" })),
    createDropsPayment: vi.fn(async (params: Record<string, any>) => {
      created.push(params);
      return { id: `pay-${params.amount}-${created.length}`, amount: params.amount };
    }),
    cancelDropsPayment: vi.fn(async ({ payment_id }: { payment_id: string }) => ({ id: payment_id })),
    transferDrops: vi.fn(async (params: Record<string, any>) => {
      transfers.push(params);
      return { id: `payout-${transfers.length}` };
    }),
    sendMessage: vi.fn(async (params: Record<string, any>) => {
      messages.push(params);
      return { message_id: `msg-${messages.length}` };
    }),
    editMessageText: vi.fn(async (params: Record<string, any>) => {
      edits.push(params);
      return { message_id: params.message_id };
    }),
  };
  const store = new MemoryStore(createDonateState(0));
  const controller = new DonateController(
    bot as unknown as Bot,
    config,
    new PaymentRegistry(bot as unknown as Bot),
    store,
    () => now,
  );
  return {
    controller,
    store,
    bot,
    created,
    transfers,
    messages,
    edits,
    setNow: (value) => {
      now = value;
    },
    setBalance: (drops) => {
      balance = drops;
    },
  };
}

function callback(
  data: string,
  userId: string,
  messageId = "m-card",
): {
  data: string;
  chatId: string;
  from: { id: string };
  callbackQuery: { message: { message_id: string } };
  answer: ReturnType<typeof vi.fn>;
} {
  return {
    data,
    chatId: "chat",
    from: { id: userId },
    callbackQuery: { message: { message_id: messageId } },
    answer: vi.fn().mockResolvedValue(true),
  };
}

function paidUpdate(
  paymentId: string,
  userId: string,
  amount: number,
  messageId?: string,
): any {
  return {
    drops_payment: {
      id: paymentId,
      status: "paid",
      payload: {
        kind: "donate",
        userId,
        chatId: "chat",
        amount,
        ...(messageId ? { messageId } : {}),
      },
    },
  };
}

function flatButtons(markup: any): any[] {
  return (markup?.inline_keyboard ?? []).flat();
}

describe("donate controller", () => {
  it("opens the card, shows top-up invoices and credits a paid donation once", async () => {
    const t = setup();

    await t.controller.open("chat", "u1", "msg-0");
    expect(t.messages).toHaveLength(1);
    expect(t.messages[0].text).toContain("Ты ещё не донатил");
    expect(t.messages[0].text).toContain("Ставка: <b>1,5% в день</b>");
    expect(flatButtons(t.messages[0].reply_markup).map((b) => b.callback_data)).toContain(
      "dn:topup",
    );

    // Top-up screen only shows amount buttons; no payment requests are created yet.
    await t.controller.handleCallback(callback("dn:topup", "u1", "m-topup") as any);
    expect(t.created).toHaveLength(0);
    expect(t.edits.at(-1)!.text).toContain("Выбери сумму");
    expect(t.edits.at(-1)!.text).toContain("Своя сумма: /donate 100");
    expect(t.edits.at(-1)!.text).not.toContain("<code>");
    const topupButtons = flatButtons(t.edits.at(-1)!.reply_markup);
    expect(topupButtons.map((b) => b.callback_data)).toEqual([
      "dn:pay:10",
      "dn:pay:25",
      "dn:pay:50",
      "dn:pay:100",
      "dn:card",
    ]);
    expect(topupButtons.some((b) => typeof b.drops_payment_id === "string")).toBe(false);

    // Choosing an amount creates exactly one pending invoice with a pay button.
    await t.controller.handleCallback(callback("dn:pay:50", "u1", "m-topup") as any);
    expect(t.created).toHaveLength(1);
    expect(t.created[0]).toMatchObject({
      chat_id: "chat",
      amount: 50,
      payload: { kind: "donate", userId: "u1", chatId: "chat", amount: 50, messageId: "m-topup" },
    });
    const paymentId = "pay-50-1";
    const invoiceButtons = flatButtons(t.edits.at(-1)!.reply_markup);
    expect(invoiceButtons[0]).toMatchObject({
      text: "Оплатить 50 дропсов",
      drops_payment_id: paymentId,
    });
    expect(invoiceButtons[1]).toMatchObject({ callback_data: "dn:topup" });

    // Paid update credits the user and edits the invoice message into the card.
    await t.controller.handleUpdate(paidUpdate(paymentId, "u1", 50, "m-topup"));
    expect(t.store.state.users.u1.deposited).toBe(50);
    expect(t.store.state.users.u1.shares).toBeCloseTo(50, 10);
    const card = t.edits.at(-1)!;
    expect(card.message_id).toBe("m-topup");
    expect(card.text).toContain("Ты задонатил: <b>50 дропсов</b>");
    expect(card.text).toContain("Сейчас на счету: <b>50 дропсов</b>");
    expect(card.text).toContain("Проценты: <b>+0 дропсов</b>");
    const cardButtons = flatButtons(card.reply_markup);
    expect(cardButtons.map((b) => b.callback_data)).toEqual([
      "dn:topup",
      "dn:wd:25",
      "dn:wd:50",
      "dn:wd:all",
      "dn:refresh",
    ]);
    expect(cardButtons.find((b) => b.callback_data === "dn:wd:all")!.text).toBe(
      "Вывести всё (50 дропсов)",
    );

    // Duplicate delivery of the same payment must not double-credit.
    const editsBefore = t.edits.length;
    await t.controller.handleUpdate(paidUpdate(paymentId, "u1", 50, "m-topup"));
    expect(t.store.state.users.u1.deposited).toBe(50);
    expect(t.store.state.users.u1.shares).toBeCloseTo(50, 10);
    expect(t.edits.length).toBe(editsBefore + 1);
    expect(t.edits.at(-1)!.text).toContain("уже зачислен");

    // Payments from games are ignored.
    await t.controller.handleUpdate({
      drops_payment: { id: "game-pay", status: "paid", payload: { game: "dice" } },
    } as any);
    expect(t.store.state.users.u1.deposited).toBe(50);
  });

  it("accrues daily and limits a withdrawal so the bank keeps ×4 of the payout", async () => {
    const t = setup();
    await t.controller.handleUpdate(paidUpdate("pay-100", "u1", 100));
    t.setNow(MS_PER_DAY);
    t.setBalance(200); // bankLimit = floor(200 / 5) = 40

    const ctx = callback("dn:wd:all", "u1");
    await t.controller.handleCallback(ctx as any);

    expect(ctx.answer).toHaveBeenCalledWith("Вывожу…", {});
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0]).toMatchObject({
      chat_id: "chat",
      amount: 40,
      idempotency_key: "donate:withdraw:u1:1",
    });
    expect(t.transfers[0].description).toContain("вывод 40 дропсов");
    // 200 - 40 = 160 >= 4 * 40
    expect(200 - t.transfers[0].amount).toBeGreaterThanOrEqual(4 * t.transfers[0].amount);

    const user = t.store.state.users.u1;
    expect(user.withdrawn).toBe(40);
    expect(user.withdrawSeq).toBe(1);
    expect(user.pendingWithdrawal).toBeUndefined();
    // 101.5 accrued - 40 withdrawn = 61.5 → 61 drops left
    expect(user.shares * t.store.state.price).toBeCloseTo(61.5, 6);
    expect(t.store.state.price).toBeCloseTo(1.015, 10);

    const edit = t.edits.at(-1)!;
    expect(edit.text).toContain("✅ Выведено 40 дропсов");
    expect(edit.text).toContain("Выведено: 40 дропсов");
    expect(edit.text).toContain("Сейчас на счету: <b>61 дропс</b>");
    expect(edit.text).toContain("Проценты: <b>+1 дропс</b>");
  });

  it("lets the user withdraw a part (25%)", async () => {
    const t = setup();
    await t.controller.handleUpdate(paidUpdate("pay-100", "u1", 100));
    await t.controller.handleCallback(callback("dn:wd:25", "u1") as any);
    expect(t.transfers).toHaveLength(1);
    expect(t.transfers[0].amount).toBe(25);
    expect(t.store.state.users.u1.withdrawn).toBe(25);
    expect(t.store.state.users.u1.shares).toBeCloseTo(75, 8);
  });

  it("blocks withdrawal when the bank cannot keep ×4 after the payout", async () => {
    const t = setup();
    await t.controller.handleUpdate(paidUpdate("pay-100", "u1", 100));
    t.setBalance(4); // floor(4 / 5) = 0

    await t.controller.handleCallback(callback("dn:wd:all", "u1") as any);
    expect(t.transfers).toHaveLength(0);
    expect(t.store.state.users.u1.withdrawn).toBe(0);
    expect(t.store.state.users.u1.pendingWithdrawal).toBeUndefined();
    expect(t.edits.at(-1)!.text).toContain("Банк пока не может выплатить");
  });

  it("retries a failed payout with the same idempotency key without double-paying", async () => {
    const t = setup();
    await t.controller.handleUpdate(paidUpdate("pay-100", "u1", 100));
    t.bot.transferDrops.mockImplementationOnce(async (params: Record<string, any>) => {
      t.transfers.push(params);
      throw new Error("network down");
    });

    await t.controller.handleCallback(callback("dn:wd:all", "u1") as any);
    expect(t.transfers).toHaveLength(1);
    expect(t.store.state.users.u1.withdrawn).toBe(0);
    expect(t.store.state.users.u1.shares).toBeCloseTo(100, 8);
    expect(t.store.state.users.u1.pendingWithdrawal).toMatchObject({
      key: "donate:withdraw:u1:1",
      amount: 100,
    });
    expect(t.edits.at(-1)!.text).toContain("не смог выплатить");

    // Next attempt finishes the pending payout with the exact same key/amount.
    await t.controller.handleCallback(callback("dn:wd:all", "u1") as any);
    expect(t.transfers).toHaveLength(2);
    expect(t.transfers[0].idempotency_key).toBe("donate:withdraw:u1:1");
    expect(t.transfers[1].idempotency_key).toBe("donate:withdraw:u1:1");
    expect(t.transfers[1].amount).toBe(100);
    const user = t.store.state.users.u1;
    expect(user.withdrawn).toBe(100);
    expect(user.withdrawSeq).toBe(1);
    expect(user.shares).toBe(0);
    expect(user.pendingWithdrawal).toBeUndefined();
    expect(t.store.state.totalShares).toBe(0);
    expect(t.edits.at(-1)!.text).toContain("✅ Выведено 100 дропсов");
  });

  it("creates a custom invoice via /donate <amount> and rejects invalid amounts", async () => {
    const t = setup();
    await t.controller.openCustom("chat", "u1", "50", "msg-1");
    expect(t.created).toHaveLength(1);
    expect(t.created[0]).toMatchObject({
      chat_id: "chat",
      amount: 50,
      payload: { kind: "donate", userId: "u1", chatId: "chat", amount: 50 },
    });
    const msg = t.messages.at(-1)!;
    expect(msg.text).toContain("Сумма: <b>50 дропсов</b>");
    expect(flatButtons(msg.reply_markup)[0]).toMatchObject({
      text: "Оплатить 50 дропсов",
      drops_payment_id: expect.any(String),
    });

    await t.controller.openCustom("chat", "u1", "abc");
    expect(t.created).toHaveLength(1);
    expect(t.messages.at(-1)!.text).toContain("Не понял сумму");

    await t.controller.openCustom("chat", "u1", "0");
    expect(t.created).toHaveLength(1);
  });
});
