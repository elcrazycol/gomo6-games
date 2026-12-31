import { randomBytes } from "node:crypto";
import type { Bot, CallbackContext, InlineKeyboardMarkup, InlineKeyboardButton, Update } from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import type { PnlRecorder } from "../../core/ledger";
import { PaymentRegistry, prepareStakePayments } from "../../core/payments";
import { formatDrops } from "../../utils/drops";
import { getDiceOdds, rollDice, settleDice, type DiceChoice } from "./engine";
import { renderDiceTable } from "./render";
import type { DicePaymentPayload, DicePaymentUpdate, DiceSession } from "./types";

const MAX_SESSIONS = 500;
const PAYMENT_DESCRIPTION = "Кубик";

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

export class DiceController {
  private readonly sessions = new Map<string, DiceSession>();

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
  ): Promise<DiceSession> {
    const session: DiceSession = {
      id: this.uniqueId(),
      chatId,
      messageId: existingMessageId ?? "",
      userId,
      phase: "bet",
      stake: 0,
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
    if (!data.startsWith("dc:")) return false;
    const [, action, id] = data.split(":");
    const session = this.sessions.get(id || "");
    if (!session) {
      await this.safeAnswer(ctx, "Игра не найдена — запусти /dice", { show_alert: true });
      return true;
    }
    if (session.chatId !== ctx.chatId || session.userId !== ctx.from.id) {
      await this.safeAnswer(ctx, "Это не твоя игра — запусти свою через /dice", {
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
        case "low":
        case "seven":
        case "high":
          await this.handleChoice(ctx, session, action);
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
    const dp = (update as unknown as { drops_payment?: DicePaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<DicePaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.game !== "dice") return;
    const session = this.sessions.get(String(payload.gameId ?? ""));
    if (dp.status === "paid") {
      const paidStake = Number(payload.stake);
      if (dp.id && Number.isFinite(paidStake) && paidStake > 0) {
        this.ledger.recordStake("dice", paidStake, dp.id, session?.userId);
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

  private async preparePayments(session: DiceSession): Promise<void> {
    session.betPayments = await prepareStakePayments(
      this.payments,
      this.config,
      session,
      { game: "dice", description: PAYMENT_DESCRIPTION },
    );
    if (session.betPayments.size === 0) {
      session.notice = "payment_error";
    } else if (session.notice === "payment_error") {
      session.notice = undefined;
    }
  }

  private async handleRefresh(ctx: CallbackContext, session: DiceSession): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Оплата уже не ожидается");
      return;
    }
    await this.safeAnswer(ctx, "Обновляю оплату…");
    await this.preparePayments(session);
    await this.editOrSend(session);
  }

  private async handleChoice(
    ctx: CallbackContext,
    session: DiceSession,
    choice: DiceChoice,
  ): Promise<void> {
    if (session.phase !== "player") {
      await this.safeAnswer(ctx, "Сейчас не время делать ставку");
      return;
    }
    const dice = rollDice();
    const settlement = settleDice(choice, dice, session.stake, this.config.rtp);
    session.choice = choice;
    session.dice = dice;
    session.sum = settlement.sum;
    session.result = settlement.won ? "win" : "lose";
    session.payout = settlement.payout;
    session.phase = "done";
    await this.safeAnswer(
      ctx,
      settlement.won
        ? `Выпало ${settlement.sum} — выигрыш +${settlement.profit}`
        : `Выпало ${settlement.sum} — мимо`,
    );
    if (settlement.payout > 0) {
      const payoutKey = `dice:${session.id}:round:${session.round}:payout`;
      try {
        await this.bot.transferDrops({
          chat_id: session.chatId,
          amount: settlement.payout,
          description: `Кубик: выплата (ставка ${formatDrops(session.stake)})`,
          idempotency_key: payoutKey,
        });
        this.ledger.recordPayout("dice", settlement.payout, payoutKey, session.userId);
      } catch (err) {
        session.notice = "payout_error";
        console.error("[dice] payout failed:", (err as Error).message);
      }
    }
    await this.editOrSend(session);
  }

  private async handleAgain(ctx: CallbackContext, session: DiceSession): Promise<void> {
    if (session.phase !== "done") {
      await this.safeAnswer(ctx, "Сейчас нельзя начать новый бросок");
      return;
    }
    session.phase = "bet";
    session.stake = 0;
    session.choice = undefined;
    session.dice = undefined;
    session.sum = undefined;
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, "Новая ставка");
    await this.editOrSend(session);
  }

  private async startRound(session: DiceSession, stake: number): Promise<void> {
    session.stake = stake;
    session.round++;
    session.phase = "player";
    session.choice = undefined;
    session.dice = undefined;
    session.sum = undefined;
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.editOrSend(session);
  }

  private keyboardFor(session: DiceSession): InlineKeyboardMarkup {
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
            [{ text: "Повторить оплату", callback_data: `dc:refresh:${session.id}` }],
            backRow,
          ],
        };
      }
      return { inline_keyboard: [...chunkPairs(buttons), backRow] };
    }
    if (session.phase === "player") {
      const odds = getDiceOdds(this.config.rtp);
      return {
        inline_keyboard: [
          [
            {
              text: `Меньше 7 ×${formatMultiplier(odds.low.multiplier)}`,
              callback_data: `dc:low:${session.id}`,
            },
            {
              text: `Больше 7 ×${formatMultiplier(odds.high.multiplier)}`,
              callback_data: `dc:high:${session.id}`,
            },
          ],
          [
            {
              text: `Ровно 7 ×${formatMultiplier(odds.seven.multiplier)}`,
              callback_data: `dc:seven:${session.id}`,
            },
          ],
        ],
      };
    }
    return {
      inline_keyboard: [[{ text: "Играть ещё", callback_data: `dc:again:${session.id}` }]],
    };
  }

  private pngBlob(session: DiceSession): Blob {
    const png = renderDiceTable(session);
    return new Blob([new Uint8Array(png)], { type: "image/png" });
  }

  private async editOrSend(session: DiceSession): Promise<void> {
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
      console.warn("[dice] edit failed, sending fresh table:", (err as Error).message);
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

  private touch(session: DiceSession): void {
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value as string | undefined;
      if (oldest) this.sessions.delete(oldest);
    }
    this.sessions.set(session.id, session);
  }
}
