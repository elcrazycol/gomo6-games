import { randomBytes } from "node:crypto";
import type { Bot, CallbackContext, InlineKeyboardMarkup, Update } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import { createShoe, type Card } from "../deck";
import { formatDrops } from "../../utils/drops";
import { getHiLoOdds, resolveHiLoGuess, type HiLoChoice } from "./engine";
import { renderHiLoTable } from "./render";
import type { HiLoPaymentPayload, HiLoPaymentUpdate, HiLoSession } from "./types";

const MAX_SESSIONS = 500;
const PAYMENT_DESCRIPTION = "Выше/Ниже";

function chunkPairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows;
}

function newSessionId(): string {
  return randomBytes(4).toString("hex");
}

function formatMultiplier(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

export class HiLoController {
  private readonly sessions = new Map<string, HiLoSession>();

  constructor(
    private readonly bot: Bot,
    private readonly config: GamesConfig,
  ) {}

  async start(chatId: string, userId: string, replyTo?: string): Promise<HiLoSession> {
    const session: HiLoSession = {
      id: this.uniqueId(),
      chatId,
      messageId: "",
      userId,
      phase: "bet",
      stake: 0,
      deck: [],
      streak: 0,
      multiplier: 1,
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

  async handleCallback(ctx: CallbackContext): Promise<boolean> {
    const data = ctx.data || "";
    if (!data.startsWith("hl:")) return false;
    const [, action, id, arg] = data.split(":");
    const session = this.sessions.get(id || "");
    if (!session) {
      await this.safeAnswer(ctx, "Игра не найдена — запусти /hilo", { show_alert: true });
      return true;
    }
    if (session.chatId !== ctx.chatId || session.userId !== ctx.from.id) {
      await this.safeAnswer(ctx, "Это не твоя игра — запусти свою через /hilo", {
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
        case "higher":
        case "lower":
          await this.handleGuess(ctx, session, action);
          break;
        case "cashout":
          await this.handleCashout(ctx, session);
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

  async handleUpdate(update: Update): Promise<void> {
    const dp = (update as unknown as { drops_payment?: HiLoPaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<HiLoPaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.game !== "hilo") return;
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

  private async handleBet(ctx: CallbackContext, session: HiLoSession, arg: string): Promise<void> {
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
      console.warn("[hilo] balance check failed:", (err as Error).message);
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
          game: "hilo",
          gameId: session.id,
          stake: amount,
        } satisfies HiLoPaymentPayload,
        idempotency_key: `hilo:${session.id}:bet:${session.betSeq}`,
        expires_in: this.config.paymentTtlSeconds,
      });
      session.phase = "awaiting_payment";
      session.stake = amount;
      session.paymentId = payment.id;
      session.notice = undefined;
      await this.safeAnswer(ctx, `Ставка ${formatDrops(amount)} — подтверди оплату`);
      await this.editOrSend(session);
    } catch (err) {
      console.error("[hilo] create payment failed:", (err as Error).message);
      session.phase = "bet";
      session.paymentId = undefined;
      session.notice = "payment_error";
      await this.safeAnswer(ctx, "Не удалось создать оплату", { show_alert: true });
      await this.editOrSend(session);
    }
  }

  private async handleCancel(ctx: CallbackContext, session: HiLoSession): Promise<void> {
    if (session.phase !== "awaiting_payment") {
      await this.safeAnswer(ctx, "Оплата уже не ожидается");
      return;
    }
    if (session.paymentId) {
      await this.cancelPayment(session.paymentId);
    }
    if (session.phase !== "awaiting_payment") {
      await this.safeAnswer(ctx, "Оплата уже прошла — карта роздана");
      return;
    }
    session.phase = "bet";
    session.paymentId = undefined;
    session.notice = undefined;
    await this.safeAnswer(ctx, "Отменено");
    await this.editOrSend(session);
  }

  private async handleGuess(
    ctx: CallbackContext,
    session: HiLoSession,
    choice: HiLoChoice,
  ): Promise<void> {
    if (session.phase !== "player" || !session.currentCard) {
      await this.safeAnswer(ctx, "Сейчас не твой ход");
      return;
    }
    const odds = getHiLoOdds(session.deck, session.currentCard, this.config.rtp);
    const option = odds[choice];
    if (!option) {
      await this.safeAnswer(ctx, "Сюда уже некуда — выбери другое направление", {
        show_alert: true,
      });
      return;
    }

    const current = session.currentCard;
    const next = this.drawCard(session);
    const outcome = resolveHiLoGuess(choice, current, next);
    session.currentCard = next;

    if (outcome === "win") {
      session.streak++;
      session.multiplier *= option.multiplier;
      await this.safeAnswer(ctx, `Угадал! Множитель ×${formatMultiplier(session.multiplier)}`);
      const nextOdds = getHiLoOdds(session.deck, next, this.config.rtp);
      if (!nextOdds.higher && !nextOdds.lower) {
        await this.performCashout(session);
        return;
      }
      await this.editOrSend(session);
      return;
    }

    session.phase = "done";
    session.result = outcome === "tie" ? "tie" : "lose";
    session.payout = 0;
    await this.safeAnswer(
      ctx,
      outcome === "tie" ? "Та же карта — ставка сгорела" : "Не угадал — ставка сгорела",
    );
    await this.editOrSend(session);
  }

  private async handleCashout(ctx: CallbackContext, session: HiLoSession): Promise<void> {
    if (session.phase !== "player") {
      await this.safeAnswer(ctx, "Сейчас нечего забирать");
      return;
    }
    if (session.streak <= 0) {
      await this.safeAnswer(ctx, "Сначала угадай хотя бы одну карту");
      return;
    }
    const payout = this.cashoutAmount(session);
    await this.safeAnswer(ctx, `Забрано ${formatDrops(payout)}`);
    await this.performCashout(session);
  }

  private async handleAgain(ctx: CallbackContext, session: HiLoSession): Promise<void> {
    if (session.phase !== "done") {
      await this.safeAnswer(ctx, "Сейчас нельзя начать новую раздачу");
      return;
    }
    session.phase = "bet";
    session.stake = 0;
    session.deck = [];
    session.currentCard = undefined;
    session.streak = 0;
    session.multiplier = 1;
    session.paymentId = undefined;
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    await this.safeAnswer(ctx, "Новая ставка");
    await this.editOrSend(session);
  }

  private async startRound(session: HiLoSession, stake: number): Promise<void> {
    session.stake = stake;
    session.round++;
    session.deck = createShoe();
    session.currentCard = this.drawCard(session);
    session.streak = 0;
    session.multiplier = 1;
    session.phase = "player";
    session.paymentId = undefined;
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    await this.editOrSend(session);
  }

  private async performCashout(session: HiLoSession): Promise<void> {
    const payout = this.cashoutAmount(session);
    session.result = "cashout";
    session.payout = payout;
    session.phase = "done";
    if (payout > 0) {
      try {
        await this.bot.transferDrops({
          chat_id: session.chatId,
          amount: payout,
          description: `Выше/Ниже: выплата (ставка ${formatDrops(session.stake)})`,
          idempotency_key: `hilo:${session.id}:round:${session.round}:payout`,
        });
      } catch (err) {
        session.notice = "payout_error";
        console.error("[hilo] payout failed:", (err as Error).message);
      }
    }
    await this.editOrSend(session);
  }

  private cashoutAmount(session: HiLoSession): number {
    return Math.max(0, Math.floor(session.stake * session.multiplier + 1e-9));
  }

  private drawCard(session: HiLoSession): Card {
    if (session.deck.length === 0) session.deck = createShoe();
    return session.deck.pop() as Card;
  }

  private keyboardFor(session: HiLoSession): InlineKeyboardMarkup {
    if (session.phase === "bet") {
      const stakeButtons = this.config.stakes.map((stake) => ({
        text: formatDrops(stake),
        callback_data: `hl:bet:${session.id}:${stake}`,
      }));
      return { inline_keyboard: chunkPairs(stakeButtons) };
    }
    if (session.phase === "awaiting_payment") {
      return {
        inline_keyboard: [
          [{ text: `Оплатить ${formatDrops(session.stake)}`, drops_payment_id: session.paymentId }],
          [{ text: "Отмена", callback_data: `hl:cancel:${session.id}` }],
        ],
      };
    }
    if (session.phase === "player" && session.currentCard) {
      const odds = getHiLoOdds(session.deck, session.currentCard, this.config.rtp);
      const rows: InlineKeyboardMarkup["inline_keyboard"] = [];
      const guessButtons: InlineKeyboardMarkup["inline_keyboard"][number] = [];
      if (odds.higher) {
        guessButtons.push({
          text: `Выше ×${formatMultiplier(odds.higher.multiplier)}`,
          callback_data: `hl:higher:${session.id}`,
        });
      }
      if (odds.lower) {
        guessButtons.push({
          text: `Ниже ×${formatMultiplier(odds.lower.multiplier)}`,
          callback_data: `hl:lower:${session.id}`,
        });
      }
      if (guessButtons.length > 0) rows.push(guessButtons);
      if (session.streak > 0) {
        rows.push([
          {
            text: `Забрать ${formatDrops(this.cashoutAmount(session))}`,
            callback_data: `hl:cashout:${session.id}`,
          },
        ]);
      }
      return { inline_keyboard: rows };
    }
    return {
      inline_keyboard: [[{ text: "Играть ещё", callback_data: `hl:again:${session.id}` }]],
    };
  }

  private pngBlob(session: HiLoSession): Blob {
    const png = renderHiLoTable(session);
    return new Blob([new Uint8Array(png)], { type: "image/png" });
  }

  private async editOrSend(session: HiLoSession): Promise<void> {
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
      console.warn("[hilo] edit failed, sending fresh table:", (err as Error).message);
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

  private touch(session: HiLoSession): void {
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value as string | undefined;
      if (oldest) this.sessions.delete(oldest);
    }
    this.sessions.set(session.id, session);
  }
}
