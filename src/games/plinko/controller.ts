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
  DEFAULT_PLINKO_RISK,
  PLINKO_RISKS,
  generatePlinkoPath,
  isPlinkoRisk,
  pathBucket,
  plinkoMultiplier,
  plinkoPayout,
  plinkoRisk,
  type PlinkoRisk,
} from "./engine";
import { renderPlinkoTable } from "./render";
import type { PlinkoPaymentPayload, PlinkoPaymentUpdate, PlinkoSession } from "./types";

const MAX_SESSIONS = 500;
const PAYMENT_DESCRIPTION = "Плинко";
const DEFAULT_ANIMATION_DELAY_MS = 140;
/** Ball frames: start on the top peg, then every 2 rows and the landing. */
export const PLINKO_ANIMATION_STEPS = [0, 2, 4, 6, 8, 10, 12] as const;

function chunkPairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows;
}

function newSessionId(): string {
  return randomBytes(4).toString("hex");
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class PlinkoController {
  private readonly sessions = new Map<string, PlinkoSession>();
  private readonly animations = new Map<string, Promise<void>>();

  constructor(
    private readonly bot: Bot,
    private readonly config: GamesConfig,
    private readonly payments: PaymentRegistry,
    private readonly ledger: PnlRecorder,
    private readonly rng: () => number = Math.random,
    private readonly animationDelayMs: number = DEFAULT_ANIMATION_DELAY_MS,
  ) {}

  async start(
    chatId: string,
    userId: string,
    replyTo?: string,
    existingMessageId?: string,
  ): Promise<PlinkoSession> {
    const session: PlinkoSession = {
      id: this.uniqueId(),
      chatId,
      messageId: existingMessageId ?? "",
      userId,
      phase: "bet",
      stake: 0,
      risk: DEFAULT_PLINKO_RISK,
      steps: [],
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

  /** Resolves when the current drop animation (if any) is finished. */
  async waitForIdle(sessionId: string): Promise<void> {
    const task = this.animations.get(sessionId);
    if (task) await task;
  }

  async handleCallback(ctx: CallbackContext): Promise<boolean> {
    const data = ctx.data || "";
    if (!data.startsWith("pl:")) return false;
    const [, action, id, arg] = data.split(":");
    const session = this.sessions.get(id || "");
    if (!session) {
      await this.safeAnswer(ctx, "Игра не найдена — запусти /plinko", { show_alert: true });
      return true;
    }
    if (session.chatId !== ctx.chatId || session.userId !== ctx.from.id) {
      await this.safeAnswer(ctx, "Это не твоя игра — запусти свою через /plinko", {
        show_alert: true,
      });
      return true;
    }
    if (session.busy) {
      await this.safeAnswer(
        ctx,
        session.phase === "dropping"
          ? "Шарик ещё катится — подожди…"
          : "Подожди, обрабатываю предыдущий ход…",
      );
      return true;
    }

    session.busy = true;
    try {
      switch (action) {
        case "risk":
          await this.handleRisk(ctx, session, arg);
          break;
        case "again":
          await this.handleAgain(ctx, session);
          break;
        case "refresh":
          await this.handleRefresh(ctx, session);
          break;
        case "wait":
          await this.safeAnswer(ctx, "Шарик ещё катится…");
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
    const dp = (update as unknown as { drops_payment?: PlinkoPaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<PlinkoPaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.game !== "plinko") return;
    const session = this.sessions.get(String(payload.gameId ?? ""));
    if (dp.status === "paid") {
      const paidStake = Number(payload.stake);
      if (dp.id && Number.isFinite(paidStake) && paidStake > 0) {
        this.ledger.recordStake("plinko", paidStake, dp.id, session?.userId);
      }
    }
    if (!session) return;

    if (dp.status === "paid") {
      this.payments.forget(session.userId, dp.id);
      if (session.phase !== "bet") return;
      const stake = Number(payload.stake) || session.stake;
      if (!Number.isFinite(stake) || stake <= 0) return;
      if (isPlinkoRisk(payload.risk)) session.risk = payload.risk;
      await this.payments.cancelAll(session.userId);
      session.betPayments?.clear();
      session.busy = true;
      try {
        await this.startRound(session, stake, session.risk);
      } catch (err) {
        session.busy = false;
        throw err;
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

  private async preparePayments(session: PlinkoSession): Promise<void> {
    session.betPayments = await prepareStakePayments(
      this.payments,
      this.config,
      session,
      {
        game: "plinko",
        description: PAYMENT_DESCRIPTION,
        extraPayload: { risk: session.risk },
      },
    );
    if (session.betPayments.size === 0) {
      session.notice = "payment_error";
    } else if (session.notice === "payment_error") {
      session.notice = undefined;
    }
  }

  private async handleRisk(
    ctx: CallbackContext,
    session: PlinkoSession,
    rawRisk: string | undefined,
  ): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Риск меняется только до ставки");
      return;
    }
    if (!isPlinkoRisk(rawRisk)) {
      await this.safeAnswer(ctx, "Нет такого режима риска");
      return;
    }
    if (rawRisk === session.risk) {
      await this.safeAnswer(ctx, `Риск: ${plinkoRisk(rawRisk).label}`);
      return;
    }
    session.risk = rawRisk;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, `Риск: ${plinkoRisk(rawRisk).label}`);
    await this.editOrSend(session);
  }

  private async handleRefresh(ctx: CallbackContext, session: PlinkoSession): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Оплата уже не ожидается");
      return;
    }
    await this.safeAnswer(ctx, "Обновляю оплату…");
    await this.preparePayments(session);
    await this.editOrSend(session);
  }

  private async handleAgain(ctx: CallbackContext, session: PlinkoSession): Promise<void> {
    if (session.phase !== "done") {
      await this.safeAnswer(ctx, "Сейчас нельзя начать новый раунд");
      return;
    }
    session.phase = "bet";
    session.stake = 0;
    session.steps = [];
    session.bucket = undefined;
    session.multiplier = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, "Новая ставка");
    await this.editOrSend(session);
  }

  private async startRound(
    session: PlinkoSession,
    stake: number,
    risk: PlinkoRisk,
  ): Promise<void> {
    session.stake = stake;
    session.round++;
    session.risk = risk;
    session.steps = generatePlinkoPath(this.rng);
    session.bucket = pathBucket(session.steps);
    session.multiplier = plinkoMultiplier(risk, session.bucket, this.config.rtp);
    session.payout = plinkoPayout(stake, risk, session.bucket, this.config.rtp);
    session.phase = "dropping";
    session.notice = undefined;
    session.betPayments = new Map();
    session.busy = true;
    await this.editOrSend(session, PLINKO_ANIMATION_STEPS[0]);
    this.launchAnimation(session);
  }

  private launchAnimation(session: PlinkoSession): void {
    const task = this.runAnimation(session)
      .catch(async (err) => {
        console.error("[plinko] animation failed:", (err as Error).message);
        session.phase = "done";
        session.notice = "payout_error";
        await this.editOrSend(session).catch(() => undefined);
      })
      .finally(() => {
        session.busy = false;
        this.animations.delete(session.id);
      });
    this.animations.set(session.id, task);
  }

  private async runAnimation(session: PlinkoSession): Promise<void> {
    for (let i = 1; i < PLINKO_ANIMATION_STEPS.length; i++) {
      await sleep(this.animationDelayMs);
      if (session.phase !== "dropping") return;
      await this.editOrSend(session, PLINKO_ANIMATION_STEPS[i]);
    }
    if (session.phase !== "dropping") return;
    await this.finalize(session);
  }

  private async finalize(session: PlinkoSession): Promise<void> {
    session.phase = "done";
    const payout = session.payout ?? 0;
    if (payout > 0) {
      const payoutKey = `plinko:${session.id}:round:${session.round}:payout`;
      try {
        await this.bot.transferDrops({
          chat_id: session.chatId,
          amount: payout,
          description: `Плинко: выплата (ставка ${formatDrops(session.stake)})`,
          idempotency_key: payoutKey,
        });
        this.ledger.recordPayout("plinko", payout, payoutKey, session.userId);
      } catch (err) {
        session.notice = "payout_error";
        console.error("[plinko] payout failed:", (err as Error).message);
      }
    }
    await this.editOrSend(session);
  }

  private keyboardFor(session: PlinkoSession): InlineKeyboardMarkup {
    if (session.phase === "bet") {
      const riskRow: InlineKeyboardButton[] = PLINKO_RISKS.map((risk) => ({
        text: risk.key === session.risk ? `${risk.label} ✓` : risk.label,
        callback_data: `pl:risk:${session.id}:${risk.key}`,
      }));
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
            riskRow,
            [{ text: "Повторить оплату", callback_data: `pl:refresh:${session.id}` }],
            backRow,
          ],
        };
      }
      return { inline_keyboard: [riskRow, ...chunkPairs(buttons), backRow] };
    }

    if (session.phase === "dropping") {
      return {
        inline_keyboard: [
          [{ text: "Шарик катится…", callback_data: `pl:wait:${session.id}` }],
        ],
      };
    }

    return {
      inline_keyboard: [
        [{ text: "Играть ещё", callback_data: `pl:again:${session.id}` }],
      ],
    };
  }

  private pngBlob(session: PlinkoSession, step?: number): Blob {
    const png = renderPlinkoTable(session, this.config.rtp, step);
    return new Blob([new Uint8Array(png)], { type: "image/png" });
  }

  private async editOrSend(session: PlinkoSession, step?: number): Promise<void> {
    const keyboard = this.keyboardFor(session);
    try {
      await this.bot.editMessageMedia({
        chat_id: session.chatId,
        message_id: session.messageId,
        media: {
          type: "photo",
          media: this.pngBlob(session, step),
        },
        reply_markup: keyboard,
      });
    } catch (err) {
      console.warn("[plinko] edit failed, sending fresh table:", (err as Error).message);
      const msg = await this.bot.sendPhoto({
        chat_id: session.chatId,
        photo: this.pngBlob(session, step),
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

  private touch(session: PlinkoSession): void {
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value as string | undefined;
      if (oldest) this.sessions.delete(oldest);
    }
    this.sessions.set(session.id, session);
  }
}
