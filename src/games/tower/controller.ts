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
  DEFAULT_TOWER_PRESET,
  TOWER_PRESETS,
  generateTower,
  isTowerPresetKey,
  towerMultiplier,
  towerPayout,
  towerPreset,
  type TowerPresetKey,
} from "./engine";
import { renderTowerTable } from "./render";
import type { TowerPaymentPayload, TowerPaymentUpdate, TowerSession } from "./types";

const MAX_SESSIONS = 500;
const PAYMENT_DESCRIPTION = "Башня";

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

export class TowerController {
  private readonly sessions = new Map<string, TowerSession>();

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
  ): Promise<TowerSession> {
    const session: TowerSession = {
      id: this.uniqueId(),
      chatId,
      messageId: existingMessageId ?? "",
      userId,
      phase: "bet",
      stake: 0,
      preset: DEFAULT_TOWER_PRESET,
      traps: [],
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
    if (!data.startsWith("tw:")) return false;
    const [, action, id, arg] = data.split(":");
    const session = this.sessions.get(id || "");
    if (!session) {
      await this.safeAnswer(ctx, "Игра не найдена — запусти /tower", { show_alert: true });
      return true;
    }
    if (session.chatId !== ctx.chatId || session.userId !== ctx.from.id) {
      await this.safeAnswer(ctx, "Это не твоя игра — запусти свою через /tower", {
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
          await this.handlePreset(ctx, session, arg);
          break;
        case "door":
          await this.handleDoor(ctx, session, arg);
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
    const dp = (update as unknown as { drops_payment?: TowerPaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<TowerPaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.game !== "tower") return;
    const session = this.sessions.get(String(payload.gameId ?? ""));
    if (dp.status === "paid") {
      const paidStake = Number(payload.stake);
      if (dp.id && Number.isFinite(paidStake) && paidStake > 0) {
        this.ledger.recordStake("tower", paidStake, dp.id, session?.userId);
      }
    }
    if (!session) return;

    if (dp.status === "paid") {
      this.payments.forget(session.userId, dp.id);
      if (session.phase !== "bet") return;
      const stake = Number(payload.stake) || session.stake;
      if (!Number.isFinite(stake) || stake <= 0) return;
      if (isTowerPresetKey(payload.preset)) session.preset = payload.preset;
      await this.payments.cancelAll(session.userId);
      session.betPayments?.clear();
      session.busy = true;
      try {
        await this.startRound(session, stake, session.preset);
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

  private async preparePayments(session: TowerSession): Promise<void> {
    session.betPayments = await prepareStakePayments(
      this.payments,
      this.config,
      session,
      {
        game: "tower",
        description: PAYMENT_DESCRIPTION,
        extraPayload: { preset: session.preset },
      },
    );
    if (session.betPayments.size === 0) {
      session.notice = "payment_error";
    } else if (session.notice === "payment_error") {
      session.notice = undefined;
    }
  }

  private async handlePreset(
    ctx: CallbackContext,
    session: TowerSession,
    rawPreset: string | undefined,
  ): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Сложность меняется только до ставки");
      return;
    }
    if (!isTowerPresetKey(rawPreset)) {
      await this.safeAnswer(ctx, "Нет такой сложности");
      return;
    }
    if (rawPreset === session.preset) {
      await this.safeAnswer(ctx, `Сложность: ${towerPreset(rawPreset).label}`);
      return;
    }
    session.preset = rawPreset;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, `Сложность: ${towerPreset(rawPreset).label}`);
    await this.editOrSend(session);
  }

  private async handleRefresh(ctx: CallbackContext, session: TowerSession): Promise<void> {
    if (session.phase !== "bet") {
      await this.safeAnswer(ctx, "Оплата уже не ожидается");
      return;
    }
    await this.safeAnswer(ctx, "Обновляю оплату…");
    await this.preparePayments(session);
    await this.editOrSend(session);
  }

  private async handleDoor(
    ctx: CallbackContext,
    session: TowerSession,
    rawDoor: string | undefined,
  ): Promise<void> {
    if (session.phase !== "player") {
      await this.safeAnswer(
        ctx,
        session.phase === "done" ? "Раунд окончен — нажми «Играть ещё»" : "Сначала сделай ставку",
      );
      return;
    }
    const preset = towerPreset(session.preset);
    const door = Number(rawDoor);
    if (!Number.isInteger(door) || door < 0 || door >= preset.doors) {
      await this.safeAnswer(ctx, "Нет такой двери");
      return;
    }

    const floor = session.opened.length;
    const traps = session.traps[floor] ?? [];
    if (traps.includes(door)) {
      session.hitFloor = floor;
      session.hitDoor = door;
      session.result = "lose";
      session.payout = 0;
      session.phase = "done";
      await this.safeAnswer(ctx, "💥 Ловушка — ставка сгорела");
      await this.editOrSend(session);
      return;
    }

    session.opened.push(door);
    if (session.opened.length >= preset.floors) {
      const payout = towerPayout(session.stake, preset, session.opened.length, this.config.rtp);
      await this.safeAnswer(ctx, `Башня пройдена! Забрано ${formatDrops(payout)}`);
      await this.performCashout(session, payout);
      return;
    }

    const mult = towerMultiplier(preset, session.opened.length, this.config.rtp);
    await this.safeAnswer(ctx, `Этаж ${session.opened.length} пройден! Множитель ×${formatMultiplier(mult)}`);
    await this.editOrSend(session);
  }

  private async handleCashout(ctx: CallbackContext, session: TowerSession): Promise<void> {
    if (session.phase !== "player") {
      await this.safeAnswer(ctx, "Сейчас нечего забирать");
      return;
    }
    if (session.opened.length <= 0) {
      await this.safeAnswer(ctx, "Пройди хотя бы один этаж");
      return;
    }
    const payout = towerPayout(
      session.stake,
      session.preset,
      session.opened.length,
      this.config.rtp,
    );
    await this.safeAnswer(ctx, `Забрано ${formatDrops(payout)}`);
    await this.performCashout(session, payout);
  }

  private async handleAgain(ctx: CallbackContext, session: TowerSession): Promise<void> {
    if (session.phase !== "done") {
      await this.safeAnswer(ctx, "Сейчас нельзя начать новый раунд");
      return;
    }
    session.phase = "bet";
    session.stake = 0;
    session.traps = [];
    session.opened = [];
    session.hitFloor = undefined;
    session.hitDoor = undefined;
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.preparePayments(session);
    await this.safeAnswer(ctx, "Новая ставка");
    await this.editOrSend(session);
  }

  private async startRound(
    session: TowerSession,
    stake: number,
    preset: TowerPresetKey,
  ): Promise<void> {
    session.stake = stake;
    session.round++;
    session.preset = preset;
    session.traps = generateTower(preset, this.rng);
    session.opened = [];
    session.hitFloor = undefined;
    session.hitDoor = undefined;
    session.phase = "player";
    session.result = undefined;
    session.payout = undefined;
    session.notice = undefined;
    session.betPayments = new Map();
    await this.editOrSend(session);
  }

  private async performCashout(session: TowerSession, payout: number): Promise<void> {
    session.result = "cashout";
    session.payout = payout;
    session.phase = "done";
    session.notice = undefined;
    if (payout > 0) {
      const payoutKey = `tower:${session.id}:round:${session.round}:payout`;
      try {
        await this.bot.transferDrops({
          chat_id: session.chatId,
          amount: payout,
          description: `Башня: выплата (ставка ${formatDrops(session.stake)})`,
          idempotency_key: payoutKey,
        });
        this.ledger.recordPayout("tower", payout, payoutKey, session.userId);
      } catch (err) {
        session.notice = "payout_error";
        console.error("[tower] payout failed:", (err as Error).message);
      }
    }
    await this.editOrSend(session);
  }

  private keyboardFor(session: TowerSession): InlineKeyboardMarkup {
    if (session.phase === "bet") {
      const diffRow: InlineKeyboardButton[] = TOWER_PRESETS.map((preset) => ({
        text: preset.key === session.preset ? `${preset.label} ✓` : preset.label,
        callback_data: `tw:diff:${session.id}:${preset.key}`,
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
            [{ text: "Повторить оплату", callback_data: `tw:refresh:${session.id}` }],
            backRow,
          ],
        };
      }
      return { inline_keyboard: [diffRow, ...chunkPairs(buttons), backRow] };
    }

    const rows: InlineKeyboardButton[][] = [];
    if (session.phase === "player") {
      const preset = towerPreset(session.preset);
      const doors: InlineKeyboardButton[] = [];
      for (let door = 0; door < preset.doors; door++) {
        doors.push({
          text: `Дверь ${door + 1}`,
          callback_data: `tw:door:${session.id}:${door}`,
        });
      }
      rows.push(doors);
      if (session.opened.length > 0) {
        const payout = towerPayout(
          session.stake,
          preset,
          session.opened.length,
          this.config.rtp,
        );
        rows.push([
          {
            text: `Забрать ${formatDrops(payout)}`,
            callback_data: `tw:cash:${session.id}`,
          },
        ]);
      }
    }
    if (session.phase === "done") {
      rows.push([{ text: "Играть ещё", callback_data: `tw:again:${session.id}` }]);
    }
    return { inline_keyboard: rows };
  }

  private pngBlob(session: TowerSession): Blob {
    const png = renderTowerTable(session, this.config.rtp);
    return new Blob([new Uint8Array(png)], { type: "image/png" });
  }

  private async editOrSend(session: TowerSession): Promise<void> {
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
      console.warn("[tower] edit failed, sending fresh table:", (err as Error).message);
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

  private touch(session: TowerSession): void {
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value as string | undefined;
      if (oldest) this.sessions.delete(oldest);
    }
    this.sessions.set(session.id, session);
  }
}
