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
  DEFAULT_MINES,
  MINE_PRESETS,
  MINES_CELLS,
  MINES_GRID_SIZE,
  minesMultiplier,
  minesPayout,
  placeMines,
} from "./engine";
import { renderMinesTable } from "./render";
import type { MinesPaymentPayload, MinesPaymentUpdate, MinesSession } from "./types";

const MAX_SESSIONS = 500;
const PAYMENT_DESCRIPTION = "Mines";
const MIN_MINES = 1;
const MAX_MINES = MINES_CELLS - 1;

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

export class MinesController {
  private readonly sessions = new Map<string, MinesSession>();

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
  ): Promise<MinesSession> {
    const session: MinesSession = {
      id: this.uniqueId(),
      chatId,
      messageId: existingMessageId ?? "",
      userId,
      phase: "bet",
      stake: 0,
      mines: DEFAULT_MINES,
      mineCells: [],
      opened: [],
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
    if (!data.startsWith("ms:")) return false;
    const [, action, id, arg] = data.split(":");
    const session = this.sessions.get(id || "");
    if (!session) {
      await this.safeAnswer(ctx, "Игра не найдена — запусти /mines", { show_alert: true });
      return true;
    }
    if (session.chatId !== ctx.chatId || session.userId !== ctx.from.id) {
      await this.safeAnswer(ctx, "Это не твоя игра — запусти свою через /mines", {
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
        case "diff":
          await this.handleDifficulty(ctx, session, arg);
          break;
        case "open":
          await this.handleOpen(ctx, session, arg);
          break;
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
    } finally {
      session.busy = false;
    }
    return true;
  }

  async handleUpdate(update: Update): Promise<void> {
    const dp = (update as unknown as { drops_payment?: MinesPaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<MinesPaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.game !== "mines") return;
    const session = this.sessions.get(String(payload.gameId ?? ""));
    if (dp.status === "paid") {
      const paidStake = Number(payload.stake);
      if (dp.id && Number.isFinite(paidStake) && paidStake > 0) {
        this.ledger.recordStake("mines", paidStake, dp.id, session?.userId);
      }
    }
    if (!session) return;

    if (dp.status === "paid") {
      this.payments.forget(session.userId, dp.id);
      if (session.phase !== "bet") return;
      const stake = Number(payload.stake) || session.stake;
      if (!Number.isFinite(stake) || stake <= 0) return;
      const payloadMines = Number(payload.mines);
      if (
        Number.isInteger(payloadMines) &&
        payloadMines >= MIN_MINES &&
        payloadMines <= MAX_MINES
      ) {
        session.mines = payloadMines;
      }
      await this.payments.cancelAll(session.userId);
      session.betPayments?.clear();
      session.busy = true;
      try {
        await this.startRound(session, stake, session.mines);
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

  private async preparePayments(session: MinesSession): Promise<void> {
    session.betPayments = await prepareStakePayments(
      this.payments,
      this.config,
      session,
      {
        game: "mines",
        description: PAYMENT_DESCRIPTION,
        extraPayload: { mines: session.mines },
      },
    );
    if (session.betPayments.size === 0) {
      session.notice = "payment_error";
    } else if (session.notice === "payment_error") {
      session.notice = undefined;
    }
  }

  private async handleDifficulty(
    ctx: CallbackContext,
    session: MinesSession,
    rawMines: string | undefined,
  ): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Сложность меняется только до ставки");
      return;
    }
    const mines = Number(rawMines);
    if (!Number.isInteger(mines) || mines < MIN_MINES || mines > MAX_MINES) {
      await this.safeAnswer(ctx, "Нет такой сложности");
      return;
    }
    if (mines === session.mines) {
      await this.safeAnswer(ctx, `Мин: ${mines}`);
      return;
    }
    session.mines = mines;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, `Мин: ${mines}`);
    await this.editOrSend(session);
  }

  private async handleRefresh(ctx: CallbackContext, session: MinesSession): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Оплата уже не ожидается");
      return;
    }
    await this.safeAnswer(ctx, "Обновляю оплату…");
    await this.preparePayments(session);
    await this.editOrSend(session);
  }

  private async handleOpen(
    ctx: CallbackContext,
    session: MinesSession,
    rawIndex: string | undefined,
  ): Promise<void> {
    if (session.phase !== "player") {
      await this.safeAnswer(
        ctx,
        session.phase === "done" ? "Раунд окончен — нажми «Играть ещё»" : "Сначала сделай ставку",
      );
      return;
    }
    const index = Number(rawIndex);
    if (!Number.isInteger(index) || index < 0 || index >= MINES_CELLS) {
      await this.safeAnswer(ctx, "Нет такой клетки");
      return;
    }
    if (session.opened.includes(index)) {
      await this.safeAnswer(ctx, "Эта клетка уже открыта");
      return;
    }

    if (session.mineCells.includes(index)) {
      session.hitCell = index;
      session.result = "lose";
      session.payout = 0;
      session.phase = "done";
      await this.safeAnswer(ctx, "💥 Мина — ставка сгорела");
      await this.editOrSend(session);
      return;
    }

    session.opened.push(index);
    const safeCells = MINES_CELLS - session.mines;
    if (session.opened.length >= safeCells) {
      const payout = minesPayout(
        session.stake,
        session.mines,
        session.opened.length,
        this.config.rtp,
      );
      await this.safeAnswer(ctx, `Поле очищено! Забрано ${formatDrops(payout)}`);
      await this.performCashout(session, payout);
      return;
    }

    const mult = minesMultiplier(session.mines, session.opened.length, this.config.rtp);
    await this.safeAnswer(ctx, `Безопасно! Множитель ×${formatMultiplier(mult)}`);
    await this.editOrSend(session);
  }

  private async handleCashout(ctx: CallbackContext, session: MinesSession): Promise<void> {
    if (session.phase !== "player") {
      await this.safeAnswer(ctx, "Сейчас нечего забирать");
      return;
    }
    if (session.opened.length <= 0) {
      await this.safeAnswer(ctx, "Открой хотя бы одну клетку");
      return;
    }
    const payout = minesPayout(
      session.stake,
      session.mines,
      session.opened.length,
      this.config.rtp,
    );
    await this.safeAnswer(ctx, `Забрано ${formatDrops(payout)}`);
    await this.performCashout(session, payout);
  }

  private async handleAgain(ctx: CallbackContext, session: MinesSession): Promise<void> {
    if (session.phase !== "done") {
      await this.safeAnswer(ctx, "Сейчас нельзя начать новый раунд");
      return;
    }
    session.phase = "bet";
    session.stake = 0;
    session.mineCells = [];
    session.opened = [];
    session.hitCell = undefined;
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, "Новая ставка");
    await this.editOrSend(session);
  }

  private async startRound(session: MinesSession, stake: number, mines: number): Promise<void> {
    session.stake = stake;
    session.round++;
    session.mines = mines;
    session.mineCells = placeMines(mines, this.rng);
    session.opened = [];
    session.hitCell = undefined;
    session.phase = "player";
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.editOrSend(session);
  }

  private async performCashout(session: MinesSession, payout: number): Promise<void> {
    session.result = "cashout";
    session.payout = payout;
    session.phase = "done";
    session.notice = undefined;
    if (payout > 0) {
      const payoutKey = `mines:${session.id}:round:${session.round}:payout`;
      try {
        await this.bot.transferDrops({
          chat_id: session.chatId,
          amount: payout,
          description: `Mines: выплата (ставка ${formatDrops(session.stake)})`,
          idempotency_key: payoutKey,
        });
        this.ledger.recordPayout("mines", payout, payoutKey, session.userId);
      } catch (err) {
        session.notice = "payout_error";
        console.error("[mines] payout failed:", (err as Error).message);
      }
    }
    await this.editOrSend(session);
  }

  private keyboardFor(session: MinesSession): InlineKeyboardMarkup {
    if (session.phase === "bet") {
      const diffRow: InlineKeyboardButton[] = MINE_PRESETS.map((mines) => ({
        text: mines === session.mines ? `Мин ${mines} ✓` : `Мин ${mines}`,
        callback_data: `ms:diff:${session.id}:${mines}`,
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
            diffRow,
            [{ text: "Повторить оплату", callback_data: `ms:refresh:${session.id}` }],
            backRow,
          ],
        };
      }
      return { inline_keyboard: [diffRow, ...chunkPairs(buttons), backRow] };
    }

    const rows: InlineKeyboardButton[][] = [];
    for (let row = 0; row < MINES_GRID_SIZE; row++) {
      const buttons: InlineKeyboardButton[] = [];
      for (let col = 0; col < MINES_GRID_SIZE; col++) {
        const index = row * MINES_GRID_SIZE + col;
        let label = "?";
        if (session.opened.includes(index)) label = "✓";
        else if (session.phase === "done" && session.mineCells.includes(index)) {
          label = session.hitCell === index ? "💥" : "💣";
        }
        buttons.push({ text: label, callback_data: `ms:open:${session.id}:${index}` });
      }
      rows.push(buttons);
    }

    if (session.phase === "player" && session.opened.length > 0) {
      const payout = minesPayout(
        session.stake,
        session.mines,
        session.opened.length,
        this.config.rtp,
      );
      rows.push([
        {
          text: `Забрать ${formatDrops(payout)}`,
          callback_data: `ms:cash:${session.id}`,
        },
      ]);
    }
    if (session.phase === "done") {
      rows.push([{ text: "Играть ещё", callback_data: `ms:again:${session.id}` }]);
    }
    return { inline_keyboard: rows };
  }

  private pngBlob(session: MinesSession): Blob {
    const png = renderMinesTable(session, this.config.rtp);
    return new Blob([new Uint8Array(png)], { type: "image/png" });
  }

  private async editOrSend(session: MinesSession): Promise<void> {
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
      console.warn("[mines] edit failed, sending fresh table:", (err as Error).message);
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

  private touch(session: MinesSession): void {
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value as string | undefined;
      if (oldest) this.sessions.delete(oldest);
    }
    this.sessions.set(session.id, session);
  }
}
