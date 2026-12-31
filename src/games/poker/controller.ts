import { randomBytes } from "node:crypto";
import type { Bot, CallbackContext, InlineKeyboardMarkup, InlineKeyboardButton, Update } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import type { PnlRecorder } from "../../core/ledger";
import { PaymentRegistry, prepareStakePayments } from "../../core/payments";
import { createShoe, type Card } from "../deck";
import { formatDrops } from "../../utils/drops";
import {
  drawDealerCards,
  settlePoker,
  type PokerCategory,
  type PokerResult,
} from "./engine";
import { renderPokerTable } from "./render";
import type { PokerPaymentPayload, PokerPaymentUpdate, PokerSession } from "./types";

const MAX_SESSIONS = 500;
const PAYMENT_DESCRIPTION = "Видеопокер";

const CATEGORY_RU: Record<PokerCategory, string> = {
  high_card: "старшая карта",
  pair: "пара",
  two_pair: "две пары",
  three_of_a_kind: "сет",
  straight: "стрит",
  flush: "флеш",
  full_house: "фулл-хаус",
  four_of_a_kind: "каре",
  straight_flush: "стрит-флеш",
  royal_flush: "роял-флеш",
};

function chunkPairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows;
}

function newSessionId(): string {
  return randomBytes(4).toString("hex");
}

export class PokerController {
  private readonly sessions = new Map<string, PokerSession>();

  constructor(
    private readonly bot: Bot,
    private readonly config: GamesConfig,
    private readonly payments: PaymentRegistry,
    private readonly ledger: PnlRecorder,
  ) {}

  async start(
    chatId: string,
    userId: string,
    replyTo?: string,
    existingMessageId?: string,
  ): Promise<PokerSession> {
    const session: PokerSession = {
      id: this.uniqueId(),
      chatId,
      messageId: existingMessageId ?? "",
      userId,
      phase: "bet",
      stake: 0,
      deck: [],
      player: [],
      dealer: [],
      held: [false, false, false, false, false],
      betSeq: 0,
      round: 0,
      betPayments: new Map(),
    };
    this.touch(session);
    await this.preparePayments(session);
    if (existingMessageId) {
      await this.editOrSend(session);
      return session;
    }
    const msg = await this.bot.sendPhoto({
      chat_id: chatId,
      photo: this.pngBlob(session),
      reply_to_message_id: replyTo,
      reply_markup: this.keyboardFor(session),
    });
    session.messageId = msg.message_id;
    return session;
  }

  async handleCallback(ctx: CallbackContext): Promise<boolean> {
    const data = ctx.data || "";
    if (!data.startsWith("pk:")) return false;
    const [, action, id, arg] = data.split(":");
    const session = this.sessions.get(id || "");
    if (!session) {
      await this.safeAnswer(ctx, "Игра не найдена — запусти /poker", { show_alert: true });
      return true;
    }
    if (session.chatId !== ctx.chatId || session.userId !== ctx.from.id) {
      await this.safeAnswer(ctx, "Это не твоя игра — запусти свою через /poker", {
        show_alert: true,
      });
      return true;
    }
    if (session.busy) {
      await this.safeAnswer(ctx, "Подожди, обрабатываю предыдущий ход…");
      return true;
    }

    session.busy = true;
    try {
      switch (action) {
        case "hold":
          await this.handleHold(ctx, session, arg || "");
          break;
        case "draw":
          await this.handleDraw(ctx, session);
          break;
        case "again":
          await this.handleAgain(ctx, session);
          break;
        case "refresh":
          await this.handleRefresh(ctx, session);
          break;
        default:
          await this.safeAnswer(ctx, "Неизвестное действие");
          break;
      }
    } finally {
      session.busy = false;
    }
    return true;
  }

  async handleUpdate(update: Update): Promise<void> {
    const dp = (update as unknown as { drops_payment?: PokerPaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<PokerPaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.game !== "poker") return;
    const session = this.sessions.get(String(payload.gameId ?? ""));
    if (dp.status === "paid") {
      const paidStake = Number(payload.stake);
      if (dp.id && Number.isFinite(paidStake) && paidStake > 0) {
        this.ledger.recordStake("poker", paidStake, dp.id, session?.userId);
      }
    }
    if (!session) return;

    if (dp.status === "paid") {
      this.payments.forget(session.userId, dp.id);
      if (session.phase !== "bet") return;
      const stake = Number(payload.stake) || session.stake;
      if (!Number.isFinite(stake) || stake <= 0) return;
      await this.payments.cancelAll(session.userId);
      session.betPayments?.clear();
      session.busy = true;
      try {
        await this.startRound(session, stake);
      } finally {
        session.busy = false;
      }
      return;
    }

    if (dp.status === "declined" || dp.status === "expired") {
      if (session.phase !== "bet" || !dp.id) return;
      if (![...(session.betPayments?.values() ?? [])].includes(dp.id)) return;
      this.payments.forget(session.userId, dp.id);
      session.notice = dp.status === "expired" ? "payment_expired" : "payment_cancelled";
      await this.preparePayments(session);
      await this.editOrSend(session);
    }
  }

  private async preparePayments(session: PokerSession): Promise<void> {
    session.betPayments = await prepareStakePayments(
      this.payments,
      this.config,
      session,
      { game: "poker", description: PAYMENT_DESCRIPTION },
    );
    if (session.betPayments.size === 0) {
      session.notice = "payment_error";
    } else if (session.notice === "payment_error") {
      session.notice = undefined;
    }
  }

  private async handleRefresh(ctx: CallbackContext, session: PokerSession): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Оплата уже не ожидается");
      return;
    }
    await this.safeAnswer(ctx, "Обновляю оплату…");
    await this.preparePayments(session);
    await this.editOrSend(session);
  }

  private async handleHold(
    ctx: CallbackContext,
    session: PokerSession,
    rawIndex: string,
  ): Promise<void> {
    if (session.phase !== "draw") {
      await this.safeAnswer(ctx, "Карты уже открыты");
      return;
    }
    const index = Number.parseInt(rawIndex, 10);
    if (!Number.isInteger(index) || index < 0 || index > 4) {
      await this.safeAnswer(ctx, "Нет такой карты");
      return;
    }
    const next = !session.held[index];
    session.held[index] = next;
    await this.safeAnswer(
      ctx,
      next ? `Карта ${index + 1} остаётся` : `Карта ${index + 1} будет заменена`,
    );
    await this.editOrSend(session);
  }

  private async handleDraw(ctx: CallbackContext, session: PokerSession): Promise<void> {
    if (session.phase !== "draw") {
      await this.safeAnswer(ctx, "Сейчас нельзя менять карты");
      return;
    }
    const player = session.player.map((card, index) =>
      session.held[index] ? card : this.drawCard(session),
    );
    const dealer = drawDealerCards(session.dealer, session.deck);
    const settlement = settlePoker(player, dealer, session.stake);

    session.player = player;
    session.dealer = dealer;
    session.phase = "done";
    session.result = settlement.result;
    session.payout = settlement.payout;
    session.notice = undefined;

    await this.safeAnswer(ctx, this.resultToast(settlement.result, settlement.playerHand.category, settlement.dealerHand.category, settlement.profit));

    if (settlement.payout > 0) {
      const payoutKey = `poker:${session.id}:round:${session.round}:payout`;
      try {
        await this.bot.transferDrops({
          chat_id: session.chatId,
          amount: settlement.payout,
          description: `Видеопокер: выплата (ставка ${formatDrops(session.stake)})`,
          idempotency_key: payoutKey,
        });
        this.ledger.recordPayout("poker", settlement.payout, payoutKey, session.userId);
      } catch (err) {
        session.notice = "payout_error";
        console.error("[poker] payout failed:", (err as Error).message);
      }
    }
    await this.editOrSend(session);
  }

  private resultToast(
    result: PokerResult,
    playerCategory: PokerCategory,
    dealerCategory: PokerCategory,
    profit: number,
  ): string {
    if (result === "win") {
      return `Победа! ${CATEGORY_RU[playerCategory]} — +${profit}`;
    }
    if (result === "push") return "Ничья — ставка возвращена";
    return `Дилер выиграл (${CATEGORY_RU[dealerCategory]})`;
  }

  private async handleAgain(ctx: CallbackContext, session: PokerSession): Promise<void> {
    if (session.phase !== "done") {
      await this.safeAnswer(ctx, "Сейчас нельзя начать новую раздачу");
      return;
    }
    session.phase = "bet";
    session.stake = 0;
    session.deck = [];
    session.player = [];
    session.dealer = [];
    session.held = [false, false, false, false, false];
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, "Новая ставка");
    await this.editOrSend(session);
  }

  private async startRound(session: PokerSession, stake: number): Promise<void> {
    session.stake = stake;
    session.round++;
    session.deck = createShoe(1);
    session.player = Array.from({ length: 5 }, () => this.drawCard(session));
    session.dealer = Array.from({ length: 5 }, () => this.drawCard(session));
    session.held = [false, false, false, false, false];
    session.phase = "draw";
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.editOrSend(session);
  }

  private drawCard(session: PokerSession): Card {
    if (session.deck.length === 0) session.deck = createShoe(1);
    return session.deck.pop() as Card;
  }

  private keyboardFor(session: PokerSession): InlineKeyboardMarkup {
    if (session.phase === "bet") {
      const buttons: InlineKeyboardButton[] = [];
      for (const stake of this.config.stakes) {
        const paymentId = session.betPayments?.get(stake);
        if (!paymentId) continue;
        buttons.push({ text: formatDrops(stake), drops_payment_id: paymentId });
      }
      const backRow: InlineKeyboardButton[] = [{ text: "Назад", callback_data: "menu:back" }];
      if (buttons.length === 0) {
        return {
          inline_keyboard: [
            [{ text: "Повторить оплату", callback_data: `pk:refresh:${session.id}` }],
            backRow,
          ],
        };
      }
      return { inline_keyboard: [...chunkPairs(buttons), backRow] };
    }
    if (session.phase === "draw") {
      const holds: InlineKeyboardButton[] = session.held.map((isHeld, index) => ({
        text: `${index + 1}${isHeld ? " ✓" : ""}`,
        callback_data: `pk:hold:${session.id}:${index}`,
      }));
      return {
        inline_keyboard: [
          holds,
          [{ text: "Заменить", callback_data: `pk:draw:${session.id}` }],
        ],
      };
    }
    return {
      inline_keyboard: [[{ text: "Играть ещё", callback_data: `pk:again:${session.id}` }]],
    };
  }

  private pngBlob(session: PokerSession): Blob {
    const png = renderPokerTable(session);
    return new Blob([new Uint8Array(png)], { type: "image/png" });
  }

  private async editOrSend(session: PokerSession): Promise<void> {
    const keyboard = this.keyboardFor(session);
    try {
      await this.bot.editMessageMedia({
        chat_id: session.chatId,
        message_id: session.messageId,
        media: {
          type: "photo",
          media: this.pngBlob(session),
        },
        reply_markup: keyboard,
      });
    } catch (err) {
      console.warn("[poker] edit failed, sending fresh table:", (err as Error).message);
      const msg = await this.bot.sendPhoto({
        chat_id: session.chatId,
        photo: this.pngBlob(session),
        reply_markup: keyboard,
      });
      session.messageId = msg.message_id;
    }
  }

  private async safeAnswer(
    ctx: CallbackContext,
    text?: string,
    options: { show_alert?: boolean } = {},
  ): Promise<void> {
    try {
      await ctx.answer(text, options);
    } catch {
      /* callback query may have expired */
    }
  }

  private uniqueId(): string {
    let id = newSessionId();
    while (this.sessions.has(id)) id = newSessionId();
    return id;
  }

  private touch(session: PokerSession): void {
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value as string | undefined;
      if (oldest) this.sessions.delete(oldest);
    }
    this.sessions.set(session.id, session);
  }
}
