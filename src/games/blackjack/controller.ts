import { randomBytes } from "node:crypto";
import type { Bot, CallbackContext, InlineKeyboardMarkup, Update } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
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
import type {
  BlackjackSession,
  DropsPaymentPayload,
  DropsPaymentUpdate,
} from "./types";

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
  ) {}

  /** Creates a fresh bet-selection message with the blackjack table photo. */
  async start(chatId: string, userId: string, replyTo?: string): Promise<BlackjackSession> {
    const session: BlackjackSession = {
      id: this.uniqueId(),
      chatId,
      messageId: "",
      userId,
      phase: "bet",
      stake: 0,
      deck: [],
      player: [],
      dealer: [],
      dealerRevealed: false,
      betSeq: 0,
      round: 0,
    };
    this.touch(session);
    const msg = await this.bot.sendPhoto({
      chat_id: chatId,
      photo: this.pngBlob(session),
      reply_to_message_id: replyTo,
      reply_markup: this.keyboardFor(session),
    });
    session.messageId = msg.message_id;
    return session;
  }

  /** Handles blackjack callbacks. Returns false when the callback is not ours. */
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
        case "bet":
          await this.handleBet(ctx, session, arg || "");
          break;
        case "cancel":
          await this.handleCancel(ctx, session);
          break;
        case "hit":
          await this.handleHit(ctx, session);
          break;
        case "stand":
          await this.handleStand(ctx, session);
          break;
        case "again":
          await this.handleAgain(ctx, session);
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

  /** Handles drops_payment updates: paid starts the round, declined/expired resets the bet screen. */
  async handleUpdate(update: Update): Promise<void> {
    const dp = (update as unknown as { drops_payment?: DropsPaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<DropsPaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.game !== "blackjack") return;
    const session = this.sessions.get(String(payload.gameId ?? ""));
    if (!session) return;
    if (session.paymentId && dp.id && dp.id !== session.paymentId) return;

    if (dp.status === "paid") {
      if (session.phase !== "awaiting_payment") return;
      const stake = Number(payload.stake) || session.stake;
      session.busy = true;
      try {
        await this.startRound(session, stake);
      } finally {
        session.busy = false;
      }
      return;
    }
    if (
      (dp.status === "declined" || dp.status === "expired" || dp.status === "cancelled") &&
      session.phase === "awaiting_payment"
    ) {
      session.phase = "bet";
      session.paymentId = undefined;
      session.notice = dp.status === "expired" ? "payment_expired" : "payment_cancelled";
      await this.editOrSend(session);
    }
  }

  private async handleBet(ctx: CallbackContext, session: BlackjackSession, arg: string): Promise<void> {
    const amount = Number.parseInt(arg, 10);
    if (
      !Number.isFinite(amount) ||
      !this.config.stakes.includes(amount) ||
      session.phase !== "bet"
    ) {
      await this.safeAnswer(ctx, "Сейчас нельзя выбрать эту ставку");
      return;
    }

    try {
      const balance = await this.bot.getDropsBalance();
      if (balance.drops < amount) {
        await this.safeAnswer(
          ctx,
          "У бота пока недостаточно дропсов для этой ставки — пополни кошелёк бота",
          { show_alert: true },
        );
        return;
      }
    } catch (err) {
      console.warn("[blackjack] balance check failed:", (err as Error).message);
    }

    if (session.paymentId) {
      await this.cancelPayment(session.paymentId);
    }
    session.betSeq++;
    try {
      const payment = await this.bot.createDropsPayment({
        chat_id: session.chatId,
        amount,
        description: `${PAYMENT_DESCRIPTION} — ставка ${formatDrops(amount)}`,
        payload: {
          game: "blackjack",
          gameId: session.id,
          stake: amount,
        } satisfies DropsPaymentPayload,
        idempotency_key: `blackjack:${session.id}:bet:${session.betSeq}`,
        expires_in: this.config.paymentTtlSeconds,
      });
      session.phase = "awaiting_payment";
      session.stake = amount;
      session.paymentId = payment.id;
      session.notice = undefined;
      await this.safeAnswer(ctx, `Ставка ${formatDrops(amount)} — подтверди оплату`);
      await this.editOrSend(session);
    } catch (err) {
      console.error("[blackjack] create payment failed:", (err as Error).message);
      session.phase = "bet";
      session.paymentId = undefined;
      session.notice = "payment_error";
      await this.safeAnswer(ctx, "Не удалось создать оплату", { show_alert: true });
      await this.editOrSend(session);
    }
  }

  private async handleCancel(ctx: CallbackContext, session: BlackjackSession): Promise<void> {
    if (session.phase !== "awaiting_payment") {
      await this.safeAnswer(ctx, "Оплата уже не ожидается");
      return;
    }
    if (session.paymentId) {
      await this.cancelPayment(session.paymentId);
    }
    // A paid update could have started the round while cancelDropsPayment ran.
    if (session.phase !== "awaiting_payment") {
      await this.safeAnswer(ctx, "Оплата уже прошла — карты розданы");
      return;
    }
    session.phase = "bet";
    session.paymentId = undefined;
    session.notice = undefined;
    await this.safeAnswer(ctx, "Отменено");
    await this.editOrSend(session);
  }

  private async handleHit(ctx: CallbackContext, session: BlackjackSession): Promise<void> {
    if (session.phase !== "player") {
      await this.safeAnswer(ctx, "Сейчас не твой ход");
      return;
    }
    await this.safeAnswer(ctx, "Ещё карту!");
    session.player.push(this.drawCard(session));
    if (this.playerDone(session)) {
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
      try {
        await this.bot.transferDrops({
          chat_id: session.chatId,
          amount: settlement.payout,
          description: `Блэкджек: выплата (ставка ${formatDrops(session.stake)})`,
          idempotency_key: `blackjack:${session.id}:round:${session.round}:payout`,
        });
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

  private playerDone(session: BlackjackSession): boolean {
    return handTotal(session.player) >= 21;
  }

  private keyboardFor(session: BlackjackSession): InlineKeyboardMarkup {
    if (session.phase === "bet") {
      const stakeButtons = this.config.stakes.map((stake) => ({
        text: formatDrops(stake),
        callback_data: `bj:bet:${session.id}:${stake}`,
      }));
      return { inline_keyboard: chunkPairs(stakeButtons) };
    }
    if (session.phase === "awaiting_payment") {
      return {
        inline_keyboard: [
          [{ text: `Оплатить ${formatDrops(session.stake)}`, drops_payment_id: session.paymentId }],
          [{ text: "Отмена", callback_data: `bj:cancel:${session.id}` }],
        ],
      };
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

  private async cancelPayment(paymentId: string): Promise<void> {
    try {
      await this.bot.cancelDropsPayment({ payment_id: paymentId });
    } catch {
      /* already resolved or expired */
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
