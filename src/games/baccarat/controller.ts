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
  BACCARAT_DECKS,
  createShoe,
  dealBaccarat,
  settleBaccarat,
  type BaccaratBet,
  type Card,
} from "./engine";
import { renderBaccaratTable } from "./render";
import type {
  BaccaratPaymentPayload,
  BaccaratPaymentUpdate,
  BaccaratSession,
} from "./types";

const MAX_SESSIONS = 500;
const PAYMENT_DESCRIPTION = "Бакара";
const BET_LABELS: Record<BaccaratBet, string> = {
  player: "Игрок",
  banker: "Банкир",
  tie: "Ничья",
};
const BET_CHOICES: BaccaratBet[] = ["player", "banker", "tie"];

function chunkPairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows;
}

function newSessionId(): string {
  return randomBytes(4).toString("hex");
}

function isBaccaratBet(value: unknown): value is BaccaratBet {
  return value === "player" || value === "banker" || value === "tie";
}

export class BaccaratController {
  private readonly sessions = new Map<string, BaccaratSession>();

  constructor(
    private readonly bot: Bot,
    private readonly config: GamesConfig,
    private readonly payments: PaymentRegistry,
    private readonly ledger: PnlRecorder,
    private readonly deckFactory: () => Card[] = () => createShoe(BACCARAT_DECKS),
  ) {}

  async start(
    chatId: string,
    userId: string,
    replyTo?: string,
    existingMessageId?: string,
  ): Promise<BaccaratSession> {
    const session: BaccaratSession = {
      id: this.uniqueId(),
      chatId,
      messageId: existingMessageId ?? "",
      userId,
      phase: "bet",
      stake: 0,
      bet: "player",
      deck: [],
      player: [],
      banker: [],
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
    if (!data.startsWith("bc:")) return false;
    const [, action, id, arg] = data.split(":");
    const session = this.sessions.get(id || "");
    if (!session) {
      await this.safeAnswer(ctx, "Игра не найдена — запусти /baccarat", { show_alert: true });
      return true;
    }
    if (session.chatId !== ctx.chatId || session.userId !== ctx.from.id) {
      await this.safeAnswer(ctx, "Это не твоя игра — запусти свою через /baccarat", {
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
          await this.handleBet(ctx, session, arg);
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
    const dp = (update as unknown as { drops_payment?: BaccaratPaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<BaccaratPaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.game !== "baccarat") return;
    const session = this.sessions.get(String(payload.gameId ?? ""));
    if (dp.status === "paid") {
      const paidStake = Number(payload.stake);
      if (dp.id && Number.isFinite(paidStake) && paidStake > 0) {
        this.ledger.recordStake("baccarat", paidStake, dp.id, session?.userId);
      }
    }
    if (!session) return;

    if (dp.status === "paid") {
      this.payments.forget(session.userId, dp.id);
      if (session.phase !== "bet") return;
      const stake = Number(payload.stake) || session.stake;
      if (!Number.isFinite(stake) || stake <= 0) return;
      if (isBaccaratBet(payload.bet)) session.bet = payload.bet;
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

  private async preparePayments(session: BaccaratSession): Promise<void> {
    session.betPayments = await prepareStakePayments(
      this.payments,
      this.config,
      session,
      {
        game: "baccarat",
        description: PAYMENT_DESCRIPTION,
        extraPayload: { bet: session.bet },
      },
    );
    if (session.betPayments.size === 0) {
      session.notice = "payment_error";
    } else if (session.notice === "payment_error") {
      session.notice = undefined;
    }
  }

  private async handleBet(
    ctx: CallbackContext,
    session: BaccaratSession,
    rawBet: string | undefined,
  ): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Ставка выбирается до раздачи");
      return;
    }
    if (!isBaccaratBet(rawBet)) {
      await this.safeAnswer(ctx, "Нет такой ставки");
      return;
    }
    if (rawBet === session.bet) {
      await this.safeAnswer(ctx, `Ставка: ${BET_LABELS[rawBet]}`);
      return;
    }
    session.bet = rawBet;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, `Ставка: ${BET_LABELS[rawBet]}`);
    await this.editOrSend(session);
  }

  private async handleRefresh(ctx: CallbackContext, session: BaccaratSession): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Оплата уже не ожидается");
      return;
    }
    await this.safeAnswer(ctx, "Обновляю оплату…");
    await this.preparePayments(session);
    await this.editOrSend(session);
  }

  private async handleAgain(ctx: CallbackContext, session: BaccaratSession): Promise<void> {
    if (session.phase !== "done") {
      await this.safeAnswer(ctx, "Сейчас нельзя начать новую раздачу");
      return;
    }
    session.phase = "bet";
    session.stake = 0;
    session.deck = [];
    session.player = [];
    session.banker = [];
    session.playerTotal = undefined;
    session.bankerTotal = undefined;
    session.natural = undefined;
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, "Новая ставка");
    await this.editOrSend(session);
  }

  private async startRound(session: BaccaratSession, stake: number): Promise<void> {
    session.stake = stake;
    session.round++;
    session.notice = undefined;
    session.betPayments = new Map();
    session.deck = this.deckFactory();
    const round = dealBaccarat(session.deck);
    const settlement = settleBaccarat(session.bet, round.result, stake);

    session.player = round.player;
    session.banker = round.banker;
    session.playerTotal = round.playerTotal;
    session.bankerTotal = round.bankerTotal;
    session.natural = round.natural;
    session.result = round.result;
    session.payout = settlement.payout;
    session.phase = "done";

    if (settlement.payout > 0) {
      const payoutKey = `baccarat:${session.id}:round:${session.round}:payout`;
      try {
        await this.bot.transferDrops({
          chat_id: session.chatId,
          amount: settlement.payout,
          description: `Бакара: выплата (ставка ${formatDrops(stake)}, ${BET_LABELS[session.bet]})`,
          idempotency_key: payoutKey,
        });
        this.ledger.recordPayout("baccarat", settlement.payout, payoutKey, session.userId);
      } catch (err) {
        session.notice = "payout_error";
        console.error("[baccarat] payout failed:", (err as Error).message);
      }
    }
    await this.editOrSend(session);
  }

  private keyboardFor(session: BaccaratSession): InlineKeyboardMarkup {
    if (session.phase === "bet") {
      const betRow: InlineKeyboardButton[] = BET_CHOICES.map((choice) => ({
        text:
          choice === session.bet ? `${BET_LABELS[choice]} ✓` : BET_LABELS[choice],
        callback_data: `bc:bet:${session.id}:${choice}`,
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
            betRow,
            [{ text: "Повторить оплату", callback_data: `bc:refresh:${session.id}` }],
            backRow,
          ],
        };
      }
      return { inline_keyboard: [betRow, ...chunkPairs(buttons), backRow] };
    }
    return {
      inline_keyboard: [[{ text: "Играть ещё", callback_data: `bc:again:${session.id}` }]],
    };
  }

  private pngBlob(session: BaccaratSession): Blob {
    const png = renderBaccaratTable(session);
    return new Blob([new Uint8Array(png)], { type: "image/png" });
  }

  private async editOrSend(session: BaccaratSession): Promise<void> {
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
      console.warn("[baccarat] edit failed, sending fresh table:", (err as Error).message);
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

  private touch(session: BaccaratSession): void {
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value as string | undefined;
      if (oldest) this.sessions.delete(oldest);
    }
    this.sessions.set(session.id, session);
  }
}
