import { randomBytes } from "node:crypto";
import type { Bot, CallbackContext, InlineKeyboardMarkup, InlineKeyboardButton, Update } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import type { PnlRecorder } from "../../core/ledger";
import { PaymentRegistry, prepareStakePayments } from "../../core/payments";
import { formatDrops } from "../../utils/drops";
import {
  createShoe,
  dealerShouldHit,
  handTotal,
  isBlackjack,
  settleRound,
  type Card,
} from "./engine";
import { renderBlackjackTable } from "./render";
import type { BlackjackSession, DropsPaymentPayload, DropsPaymentUpdate } from "./types";

const MAX_SESSIONS = 500;
const PAYMENT_DESCRIPTION = "Блэкджек";

function chunkPairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows;
}

function newSessionId(): string {
  return randomBytes(4).toString("hex");
}

export class BlackjackController {
  private readonly sessions = new Map<string, BlackjackSession>();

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
  ): Promise<BlackjackSession> {
    const session: BlackjackSession = {
      id: this.uniqueId(),
      chatId,
      messageId: existingMessageId ?? "",
      userId,
      phase: "bet",
      stake: 0,
      deck: [],
      player: [],
      dealer: [],
      dealerRevealed: false,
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
    if (!data.startsWith("bj:")) return false;
    const [, action, id, arg] = data.split(":");
    const session = this.sessions.get(id || "");
    if (!session) {
      await this.safeAnswer(ctx, "Игра не найдена — запусти /blackjack", { show_alert: true });
      return true;
    }
    if (session.chatId !== ctx.chatId || session.userId !== ctx.from.id) {
      await this.safeAnswer(ctx, "Это не твоя игра — запусти свою через /blackjack", {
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
        case "hit":
          await this.handleHit(ctx, session);
          break;
        case "stand":
          await this.handleStand(ctx, session);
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
    const dp = (update as unknown as { drops_payment?: DropsPaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<DropsPaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.game !== "blackjack") return;
    const session = this.sessions.get(String(payload.gameId ?? ""));
    if (dp.status === "paid") {
      const paidStake = Number(payload.stake);
      if (dp.id && Number.isFinite(paidStake) && paidStake > 0) {
        this.ledger.recordStake("blackjack", paidStake, dp.id, session?.userId);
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
    // status "cancelled" is a bot-initiated cancellation (refresh/new table) — ignore.
  }

  private async preparePayments(session: BlackjackSession): Promise<void> {
    session.betPayments = await prepareStakePayments(
      this.payments,
      this.config,
      session,
      { game: "blackjack", description: PAYMENT_DESCRIPTION },
    );
    if (session.betPayments.size === 0) {
      session.notice = "payment_error";
    } else if (session.notice === "payment_error") {
      session.notice = undefined;
    }
  }

  private async handleRefresh(ctx: CallbackContext, session: BlackjackSession): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Оплата уже не ожидается");
      return;
    }
    await this.safeAnswer(ctx, "Обновляю оплату…");
    await this.preparePayments(session);
    await this.editOrSend(session);
  }

  private async handleHit(ctx: CallbackContext, session: BlackjackSession): Promise<void> {
    if (session.phase !== "player") {
      await this.safeAnswer(ctx, "Сейчас не твой ход");
      return;
    }
    await this.safeAnswer(ctx, "Ещё карту!");
    session.player.push(this.drawCard(session));
    if (handTotal(session.player) >= 21) {
      await this.settle(session);
    } else {
      await this.editOrSend(session);
    }
  }

  private async handleStand(ctx: CallbackContext, session: BlackjackSession): Promise<void> {
    if (session.phase !== "player") {
      await this.safeAnswer(ctx, "Сейчас не твой ход");
      return;
    }
    await this.safeAnswer(ctx, "Хватит — ход дилера");
    await this.settle(session);
  }

  private async handleAgain(ctx: CallbackContext, session: BlackjackSession): Promise<void> {
    if (session.phase !== "done") {
      await this.safeAnswer(ctx, "Сейчас нельзя начать новую раздачу");
      return;
    }
    session.phase = "bet";
    session.stake = 0;
    session.deck = [];
    session.player = [];
    session.dealer = [];
    session.dealerRevealed = false;
    session.paymentId = undefined;
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, "Новая ставка");
    await this.editOrSend(session);
  }

  private async startRound(session: BlackjackSession, stake: number): Promise<void> {
    session.stake = stake;
    session.round++;
    session.deck = createShoe();
    session.player = [this.drawCard(session), this.drawCard(session)];
    session.dealer = [this.drawCard(session), this.drawCard(session)];
    session.dealerRevealed = false;
    session.phase = "player";
    session.paymentId = undefined;
    session.betPayments = new Map();
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;

    if (isBlackjack(session.player)) {
      await this.settle(session);
      return;
    }
    await this.editOrSend(session);
  }

  private async settle(session: BlackjackSession): Promise<void> {
    session.dealerRevealed = true;
    while (dealerShouldHit(session.dealer)) {
      session.dealer.push(this.drawCard(session));
    }
    const settlement = settleRound(session.player, session.dealer, session.stake);
    session.result = settlement.result;
    session.payout = settlement.payout;
    session.phase = "done";

    if (settlement.payout > 0) {
      const payoutKey = `blackjack:${session.id}:round:${session.round}:payout`;
      try {
        await this.bot.transferDrops({
          chat_id: session.chatId,
          amount: settlement.payout,
          description: `Блэкджек: выплата (ставка ${formatDrops(session.stake)})`,
          idempotency_key: payoutKey,
        });
        this.ledger.recordPayout("blackjack", settlement.payout, payoutKey, session.userId);
      } catch (err) {
        session.notice = "payout_error";
        console.error("[blackjack] payout failed:", (err as Error).message);
      }
    }
    await this.editOrSend(session);
  }

  private drawCard(session: BlackjackSession): Card {
    if (session.deck.length === 0) session.deck = createShoe();
    return session.deck.pop() as Card;
  }

  private keyboardFor(session: BlackjackSession): InlineKeyboardMarkup {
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
            [{ text: "Повторить оплату", callback_data: `bj:refresh:${session.id}` }],
            backRow,
          ],
        };
      }
      return { inline_keyboard: [...chunkPairs(buttons), backRow] };
    }
    if (session.phase === "player") {
      return {
        inline_keyboard: [
          [
            { text: "Ещё", callback_data: `bj:hit:${session.id}` },
            { text: "Хватит", callback_data: `bj:stand:${session.id}` },
          ],
        ],
      };
    }
    return {
      inline_keyboard: [[{ text: "Играть ещё", callback_data: `bj:again:${session.id}` }]],
    };
  }

  private pngBlob(session: BlackjackSession): Blob {
    const png = renderBlackjackTable(session);
    return new Blob([new Uint8Array(png)], { type: "image/png" });
  }

  private async editOrSend(session: BlackjackSession): Promise<void> {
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
      console.warn("[blackjack] edit failed, sending fresh table:", (err as Error).message);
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

  private touch(session: BlackjackSession): void {
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value as string | undefined;
      if (oldest) this.sessions.delete(oldest);
    }
    this.sessions.set(session.id, session);
  }
}
