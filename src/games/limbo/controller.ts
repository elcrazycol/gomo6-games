import { randomBytes } from "node:crypto";
import type {
  Bot,
  CallbackContext,
  InlineKeyboardButton,
  InlineKeyboardMarkup,
  Update,
} from "@gomo6/bot";
import type { GamesConfig } from "../../config";
import type { PnlRecorder } from "../../core/ledger";
import { PaymentRegistry, prepareStakePayments } from "../../core/payments";
import { formatDrops } from "../../utils/drops";
import {
  DEFAULT_LIMBO_TARGET,
  LIMBO_TARGETS,
  limboChance,
  limboPayout,
  limboRoll,
  limboWin,
} from "./engine";
import { renderLimboTable } from "./render";
import type { LimboPaymentPayload, LimboPaymentUpdate, LimboSession } from "./types";

const MAX_SESSIONS = 500;
const PAYMENT_DESCRIPTION = "Лимбо";

function chunkPairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows;
}

function chunkFour<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 4) rows.push(items.slice(i, i + 4));
  return rows;
}

function newSessionId(): string {
  return randomBytes(4).toString("hex");
}

function formatTarget(value: number): string {
  return `×${String(Math.round(value * 100) / 100)}`;
}

export class LimboController {
  private readonly sessions = new Map<string, LimboSession>();

  constructor(
    private readonly bot: Bot,
    private readonly config: GamesConfig,
    private readonly payments: PaymentRegistry,
    private readonly ledger: PnlRecorder,
    private readonly rng: () => number = Math.random,
  ) {}

  async start(
    chatId: string,
    userId: string,
    replyTo?: string,
    existingMessageId?: string,
  ): Promise<LimboSession> {
    const session: LimboSession = {
      id: this.uniqueId(),
      chatId,
      messageId: existingMessageId ?? "",
      userId,
      phase: "bet",
      stake: 0,
      target: DEFAULT_LIMBO_TARGET,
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
    if (!data.startsWith("lb:")) return false;
    const [, action, id, arg] = data.split(":");
    const session = this.sessions.get(id || "");
    if (!session) {
      await this.safeAnswer(ctx, "Игра не найдена — запусти /limbo", { show_alert: true });
      return true;
    }
    if (session.chatId !== ctx.chatId || session.userId !== ctx.from.id) {
      await this.safeAnswer(ctx, "Это не твоя игра — запусти свою через /limbo", {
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
        case "target":
          await this.handleTarget(ctx, session, arg);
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
    const dp = (update as unknown as { drops_payment?: LimboPaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<LimboPaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.game !== "limbo") return;
    const session = this.sessions.get(String(payload.gameId ?? ""));
    if (dp.status === "paid") {
      const paidStake = Number(payload.stake);
      if (dp.id && Number.isFinite(paidStake) && paidStake > 0) {
        this.ledger.recordStake("limbo", paidStake, dp.id, session?.userId);
      }
    }
    if (!session) return;

    if (dp.status === "paid") {
      this.payments.forget(session.userId, dp.id);
      if (session.phase !== "bet") return;
      const stake = Number(payload.stake) || session.stake;
      if (!Number.isFinite(stake) || stake <= 0) return;
      const payloadTarget = Number(payload.target);
      if (
        Number.isFinite(payloadTarget) &&
        payloadTarget > 0 &&
        LIMBO_TARGETS.includes(payloadTarget as (typeof LIMBO_TARGETS)[number])
      ) {
        session.target = payloadTarget;
      }
      await this.payments.cancelAll(session.userId);
      session.betPayments?.clear();
      session.busy = true;
      try {
        await this.startRound(session, stake, session.target);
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

  private async preparePayments(session: LimboSession): Promise<void> {
    session.betPayments = await prepareStakePayments(
      this.payments,
      this.config,
      session,
      {
        game: "limbo",
        description: PAYMENT_DESCRIPTION,
        extraPayload: { target: session.target },
      },
    );
    if (session.betPayments.size === 0) {
      session.notice = "payment_error";
    } else if (session.notice === "payment_error") {
      session.notice = undefined;
    }
  }

  private async handleTarget(
    ctx: CallbackContext,
    session: LimboSession,
    rawIndex: string | undefined,
  ): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Цель меняется только до ставки");
      return;
    }
    const index = Number(rawIndex);
    if (!Number.isInteger(index) || index < 0 || index >= LIMBO_TARGETS.length) {
      await this.safeAnswer(ctx, "Нет такой цели");
      return;
    }
    const target = LIMBO_TARGETS[index];
    if (target === session.target) {
      await this.safeAnswer(ctx, `Цель: ${formatTarget(target)}`);
      return;
    }
    session.target = target;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(
      ctx,
      `Цель ${formatTarget(target)} · шанс ${Math.round(limboChance(target, this.config.rtp) * 100)}%`,
    );
    await this.editOrSend(session);
  }

  private async handleRefresh(ctx: CallbackContext, session: LimboSession): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Оплата уже не ожидается");
      return;
    }
    await this.safeAnswer(ctx, "Обновляю оплату…");
    await this.preparePayments(session);
    await this.editOrSend(session);
  }

  private async handleAgain(ctx: CallbackContext, session: LimboSession): Promise<void> {
    if (session.phase !== "done") {
      await this.safeAnswer(ctx, "Сейчас нельзя начать новый раунд");
      return;
    }
    session.phase = "bet";
    session.stake = 0;
    session.roll = undefined;
    session.win = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, "Новая ставка");
    await this.editOrSend(session);
  }

  private async startRound(session: LimboSession, stake: number, target: number): Promise<void> {
    session.stake = stake;
    session.round++;
    session.target = target;
    session.roll = limboRoll(this.config.rtp, this.rng);
    session.win = limboWin(target, session.roll);
    session.payout = session.win
      ? limboPayout(stake, target, session.roll)
      : 0;
    session.phase = "done";
    session.notice = undefined;
    session.betPayments = new Map();

    const payout = session.payout;
    if (payout > 0) {
      const payoutKey = `limbo:${session.id}:round:${session.round}:payout`;
      try {
        await this.bot.transferDrops({
          chat_id: session.chatId,
          amount: payout,
          description: `Лимбо: выплата (ставка ${formatDrops(session.stake)})`,
          idempotency_key: payoutKey,
        });
        this.ledger.recordPayout("limbo", payout, payoutKey, session.userId);
      } catch (err) {
        session.notice = "payout_error";
        console.error("[limbo] payout failed:", (err as Error).message);
      }
    }
    await this.editOrSend(session);
  }

  private keyboardFor(session: LimboSession): InlineKeyboardMarkup {
    if (session.phase === "bet") {
      const targetButtons: InlineKeyboardButton[] = LIMBO_TARGETS.map((target, index) => ({
        text: target === session.target ? `${formatTarget(target)} ✓` : formatTarget(target),
        callback_data: `lb:target:${session.id}:${index}`,
      }));
      const targetRows = chunkFour(targetButtons);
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
            ...targetRows,
            [{ text: "Повторить оплату", callback_data: `lb:refresh:${session.id}` }],
            backRow,
          ],
        };
      }
      return { inline_keyboard: [...targetRows, ...chunkPairs(buttons), backRow] };
    }

    return {
      inline_keyboard: [
        [{ text: "Играть ещё", callback_data: `lb:again:${session.id}` }],
      ],
    };
  }

  private pngBlob(session: LimboSession): Blob {
    const png = renderLimboTable(session, this.config.rtp);
    return new Blob([new Uint8Array(png)], { type: "image/png" });
  }

  private async editOrSend(session: LimboSession): Promise<void> {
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
      console.warn("[limbo] edit failed, sending fresh table:", (err as Error).message);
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

  private touch(session: LimboSession): void {
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value as string | undefined;
      if (oldest) this.sessions.delete(oldest);
    }
    this.sessions.set(session.id, session);
  }
}
