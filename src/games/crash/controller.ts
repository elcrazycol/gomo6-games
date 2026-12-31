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
  crashMultiplierAt,
  crashPayout,
  crashPoint,
  crashTimeMs,
} from "./engine";
import { renderCrashTable } from "./render";
import type { CrashPaymentPayload, CrashPaymentUpdate, CrashSession } from "./types";

const MAX_SESSIONS = 500;
const PAYMENT_DESCRIPTION = "Краш";
const DEFAULT_FRAME_DELAY_MS = 300;

export interface CrashClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface CrashControllerOptions {
  frameDelayMs?: number;
  clock?: CrashClock;
}

const DEFAULT_CLOCK: CrashClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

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

export class CrashController {
  private readonly sessions = new Map<string, CrashSession>();
  private readonly flights = new Map<string, Promise<void>>();
  private readonly editChains = new Map<string, Promise<void>>();
  private readonly clock: CrashClock;
  private readonly frameDelayMs: number;

  constructor(
    private readonly bot: Bot,
    private readonly config: GamesConfig,
    private readonly payments: PaymentRegistry,
    private readonly ledger: PnlRecorder,
    private readonly rng: () => number = Math.random,
    options: CrashControllerOptions = {},
  ) {
    this.clock = options.clock ?? DEFAULT_CLOCK;
    this.frameDelayMs = options.frameDelayMs ?? DEFAULT_FRAME_DELAY_MS;
  }

  async start(
    chatId: string,
    userId: string,
    replyTo?: string,
    existingMessageId?: string,
  ): Promise<CrashSession> {
    const session: CrashSession = {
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

  /** Resolves when the current flight animation (if any) has finished. */
  async waitForIdle(sessionId: string): Promise<void> {
    const task = this.flights.get(sessionId);
    if (task) await task;
  }

  async handleCallback(ctx: CallbackContext): Promise<boolean> {
    const data = ctx.data || "";
    if (!data.startsWith("cr:")) return false;
    const [, action, id] = data.split(":");
    const session = this.sessions.get(id || "");
    if (!session) {
      await this.safeAnswer(ctx, "Игра не найдена — запусти /crash", { show_alert: true });
      return true;
    }
    if (session.chatId !== ctx.chatId || session.userId !== ctx.from.id) {
      await this.safeAnswer(ctx, "Это не твоя игра — запусти свою через /crash", {
        show_alert: true,
      });
      return true;
    }

    switch (action) {
      case "cash":
        await this.handleCashout(ctx, session);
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
    return true;
  }

  async handleUpdate(update: Update): Promise<void> {
    const dp = (update as unknown as { drops_payment?: CrashPaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<CrashPaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.game !== "crash") return;
    const session = this.sessions.get(String(payload.gameId ?? ""));
    if (dp.status === "paid") {
      const paidStake = Number(payload.stake);
      if (dp.id && Number.isFinite(paidStake) && paidStake > 0) {
        this.ledger.recordStake("crash", paidStake, dp.id, session?.userId);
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
      await this.startRound(session, stake);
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

  private async preparePayments(session: CrashSession): Promise<void> {
    session.betPayments = await prepareStakePayments(
      this.payments,
      this.config,
      session,
      {
        game: "crash",
        description: PAYMENT_DESCRIPTION,
      },
    );
    if (session.betPayments.size === 0) {
      session.notice = "payment_error";
    } else if (session.notice === "payment_error") {
      session.notice = undefined;
    }
  }

  private async handleRefresh(ctx: CallbackContext, session: CrashSession): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Оплата уже не ожидается");
      return;
    }
    await this.safeAnswer(ctx, "Обновляю оплату…");
    await this.preparePayments(session);
    await this.editOrSend(session);
  }

  private async handleAgain(ctx: CallbackContext, session: CrashSession): Promise<void> {
    if (session.phase !== "done") {
      await this.safeAnswer(ctx, "Сейчас нельзя начать новый раунд");
      return;
    }
    session.phase = "bet";
    session.stake = 0;
    session.crashPoint = undefined;
    session.startedAt = undefined;
    session.crashAtMs = undefined;
    session.multiplier = undefined;
    session.result = undefined;
    session.cashedOutMultiplier = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, "Новая ставка");
    await this.editOrSend(session);
  }

  private async startRound(session: CrashSession, stake: number): Promise<void> {
    session.stake = stake;
    session.round++;
    const round = session.round;
    session.crashPoint = crashPoint(this.config.rtp, this.rng);
    session.startedAt = this.clock.now();
    session.crashAtMs = session.startedAt + crashTimeMs(session.crashPoint);
    session.multiplier = 1;
    session.phase = "flying";
    session.result = undefined;
    session.cashedOutMultiplier = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.editOrSend(session);
    this.launchFlight(session, round);
  }

  private launchFlight(session: CrashSession, round: number): void {
    let task!: Promise<void>;
    task = this.runFlight(session, round)
      .catch(async (err) => {
        console.error("[crash] flight failed:", (err as Error).message);
        if (session.round === round && session.phase === "flying") {
          session.phase = "done";
          session.result = "crash";
          session.payout = 0;
          session.multiplier = session.crashPoint ?? 1;
          await this.editOrSend(session).catch(() => undefined);
        }
      })
      .finally(() => {
        if (this.flights.get(session.id) === task) this.flights.delete(session.id);
      });
    this.flights.set(session.id, task);
  }

  private async runFlight(session: CrashSession, round: number): Promise<void> {
    while (session.phase === "flying" && session.round === round) {
      await this.clock.sleep(this.frameDelayMs);
      if (session.phase !== "flying" || session.round !== round) return;
      const now = this.clock.now();
      if (now >= (session.crashAtMs ?? 0)) {
        await this.finalizeCrash(session, round);
        return;
      }
      session.multiplier = crashMultiplierAt(
        Math.max(0, now - (session.startedAt ?? now)),
      );
      await this.editOrSend(session);
    }
  }

  private async finalizeCrash(session: CrashSession, round: number): Promise<void> {
    if (session.phase !== "flying" || session.round !== round) return;
    session.phase = "done";
    session.result = "crash";
    session.payout = 0;
    session.multiplier = session.crashPoint ?? session.multiplier ?? 1;
    await this.editOrSend(session);
  }

  private async handleCashout(ctx: CallbackContext, session: CrashSession): Promise<void> {
    if (session.phase !== "flying") {
      await this.safeAnswer(
        ctx,
        session.phase === "done" ? "Раунд уже окончен" : "Сначала сделай ставку",
      );
      return;
    }
    const now = this.clock.now();
    if (now >= (session.crashAtMs ?? 0)) {
      await this.safeAnswer(ctx, "💥 Ракета взорвалась — ставка сгорела", {
        show_alert: true,
      });
      await this.finalizeCrash(session, session.round);
      return;
    }

    const elapsed = Math.max(0, now - (session.startedAt ?? now));
    const multiplier = crashMultiplierAt(elapsed);
    const payout = crashPayout(session.stake, multiplier);
    session.phase = "done";
    session.result = "cashout";
    session.cashedOutMultiplier = multiplier;
    session.multiplier = multiplier;
    session.payout = payout;
    session.notice = undefined;

    await this.safeAnswer(ctx, `Забрано ${formatDrops(payout)} (×${formatMultiplier(multiplier)})`);
    if (payout > 0) {
      const payoutKey = `crash:${session.id}:round:${session.round}:payout`;
      try {
        await this.bot.transferDrops({
          chat_id: session.chatId,
          amount: payout,
          description: `Краш: выплата (ставка ${formatDrops(session.stake)})`,
          idempotency_key: payoutKey,
        });
        this.ledger.recordPayout("crash", payout, payoutKey, session.userId);
      } catch (err) {
        session.notice = "payout_error";
        console.error("[crash] payout failed:", (err as Error).message);
      }
    }
    await this.editOrSend(session);
  }

  private keyboardFor(session: CrashSession): InlineKeyboardMarkup {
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
            [{ text: "Повторить оплату", callback_data: `cr:refresh:${session.id}` }],
            backRow,
          ],
        };
      }
      return { inline_keyboard: [...chunkPairs(buttons), backRow] };
    }

    if (session.phase === "flying") {
      const payout = crashPayout(session.stake, Math.max(1, session.multiplier ?? 1));
      return {
        inline_keyboard: [
          [
            {
              text: `Забрать ${formatDrops(payout)}`,
              callback_data: `cr:cash:${session.id}`,
            },
          ],
        ],
      };
    }

    return {
      inline_keyboard: [
        [{ text: "Играть ещё", callback_data: `cr:again:${session.id}` }],
      ],
    };
  }

  private pngBlob(session: CrashSession): Blob {
    const png = renderCrashTable(session, this.config.rtp);
    return new Blob([new Uint8Array(png)], { type: "image/png" });
  }

  private editOrSend(session: CrashSession): Promise<void> {
    const previous = this.editChains.get(session.id) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => this.doEditOrSend(session));
    this.editChains.set(session.id, next);
    void next
      .catch(() => undefined)
      .then(() => {
        if (this.editChains.get(session.id) === next) this.editChains.delete(session.id);
      });
    return next;
  }

  private async doEditOrSend(session: CrashSession): Promise<void> {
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
      console.warn("[crash] edit failed, sending fresh table:", (err as Error).message);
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

  private touch(session: CrashSession): void {
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value as string | undefined;
      if (oldest) this.sessions.delete(oldest);
    }
    this.sessions.set(session.id, session);
  }
}
