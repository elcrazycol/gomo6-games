import { randomBytes } from "node:crypto";
import type {
  Bot,
  CallbackContext,
  InlineKeyboardButton,
  InlineKeyboardMarkup,
  MessageContext,
  Update,
} from "@gomo6/bot";
import type { GamesConfig } from "../config";
import type { PaymentRegistry } from "../core/payments";
import { formatDrops } from "../utils/drops";
import {
  applyAccrual,
  completePendingWithdrawal,
  computeBankLimit,
  coverageRatio,
  creditDeposit,
  formatPercent,
  isPaymentProcessed,
  markPaymentProcessed,
  planWithdraw,
  startPendingWithdrawal,
  totalLiabilities,
  userBalanceDrops,
  type DonateState,
  type WithdrawMode,
} from "./engine";
import type { DonateStore } from "./store";

interface DonatePaymentPayload {
  kind: "donate";
  userId: string;
  chatId: string;
  amount: number;
  /** Message to edit into the donate card after payment (top-up screen). */
  messageId?: string;
}

interface DonatePaymentUpdate {
  id?: string;
  status?: string;
  payload?: unknown;
}

interface CardSnapshot {
  userId: string;
  deposited: number;
  withdrawn: number;
  balanceDrops: number;
  profit: number;
  price: number;
  botBalance: number | null;
  coverage: number | null;
  bankLimit: number;
  withdrawMax: number;
  notice?: string;
}

function chunkPairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows;
}

export class DonateController {
  private readonly state: DonateState;
  private readonly busyUsers = new Set<string>();
  private readonly donatePayments = new Map<string, string>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly bot: Bot,
    private readonly config: GamesConfig,
    private readonly payments: PaymentRegistry,
    private readonly store: DonateStore,
    private readonly now: () => number = Date.now,
  ) {
    this.state = store.load(this.now());
  }

  async handleCommand(ctx: MessageContext, args: string): Promise<void> {
    const trimmed = args.trim();
    if (!trimmed) {
      await this.open(ctx.chatId, ctx.from.id, ctx.messageId);
      return;
    }
    await this.openCustom(ctx.chatId, ctx.from.id, trimmed, ctx.messageId);
  }

  /** `/donate` — show the user's share card with a top-up button. */
  async open(chatId: string, userId: string, replyTo?: string): Promise<void> {
    const snapshot = await this.refreshSnapshot(userId);
    await this.bot.sendMessage({
      chat_id: chatId,
      text: this.renderCard(snapshot),
      parse_mode: "HTML",
      reply_to_message_id: replyTo,
      reply_markup: this.mainKeyboard(snapshot),
    });
  }

  /** `/donate 50` — create a single custom-amount payment request. */
  async openCustom(
    chatId: string,
    userId: string,
    rawAmount: string,
    replyTo?: string,
  ): Promise<void> {
    const trimmed = rawAmount.trim();
    const amount = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
    const max = this.config.donate.maxAmount;
    if (!Number.isFinite(amount) || amount <= 0 || amount > max) {
      await this.bot.sendMessage({
        chat_id: chatId,
        text: `Не понял сумму. Напиши целое число дропсов от 1 до ${max}: например, /donate 50`,
        reply_to_message_id: replyTo,
      });
      return;
    }
    await this.sendInvoice(chatId, userId, amount, replyTo);
  }

  async handleCallback(ctx: CallbackContext): Promise<boolean> {
    const data = ctx.data || "";
    if (!data.startsWith("dn:")) return false;
    const [, action, mode] = data.split(":");
    const userId = ctx.from.id;
    if (this.busyUsers.has(userId)) {
      await this.safeAnswer(ctx, "Подожди, обрабатываю предыдущий запрос…");
      return true;
    }
    this.busyUsers.add(userId);
    try {
      switch (action) {
        case "refresh":
        case "card":
          await this.safeAnswer(ctx, "Обновляю…");
          await this.showCardEdit(ctx, userId);
          break;
        case "topup":
          await this.safeAnswer(ctx, "Открываю пополнение…");
          await this.showTopup(ctx, userId);
          break;
        case "pay":
          await this.showInvoiceForAmount(ctx, userId, mode);
          break;
        case "wd":
          await this.withdrawCallback(ctx, userId, mode === "25" || mode === "50" ? mode : "all");
          break;
        default:
          await this.safeAnswer(ctx, "Неизвестное действие");
          break;
      }
    } finally {
      this.busyUsers.delete(userId);
    }
    return true;
  }

  async handleUpdate(update: Update): Promise<void> {
    const dp = (update as unknown as { drops_payment?: DonatePaymentUpdate }).drops_payment;
    if (!dp || typeof dp !== "object") return;
    const payload = dp.payload as Partial<DonatePaymentPayload> | undefined;
    if (!payload || typeof payload !== "object" || payload.kind !== "donate") return;
    const paymentId = typeof dp.id === "string" ? dp.id : "";
    const payloadUserId = typeof payload.userId === "string" ? payload.userId : "";
    if (dp.status !== "paid") {
      if (paymentId && payloadUserId) {
        this.payments.forget(payloadUserId, paymentId);
        if (this.donatePayments.get(payloadUserId) === paymentId) {
          this.donatePayments.delete(payloadUserId);
        }
      }
      return;
    }

    const userId = payloadUserId;
    const chatId = typeof payload.chatId === "string" ? payload.chatId : "";
    const amount = Number(payload.amount);
    const messageId = typeof payload.messageId === "string" ? payload.messageId : undefined;
    if (
      !paymentId ||
      !userId ||
      !chatId ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !Number.isInteger(amount)
    ) {
      return;
    }

    this.payments.forget(userId, paymentId);
    if (this.donatePayments.get(userId) === paymentId) this.donatePayments.delete(userId);
    const now = this.now();
    const snapshot = await this.exclusive(async () => {
      const botBalance = await this.fetchBalance();
      const accrual = applyAccrual(this.state, now, botBalance, this.config.donate);
      if (isPaymentProcessed(this.state, paymentId)) {
        if (accrual.days > 0) this.persist();
        return this.snapshot(userId, botBalance, `Донат ${formatDrops(amount)} уже зачислен.`);
      }
      creditDeposit(this.state, userId, amount, { nowMs: now, botBalance }, this.config.donate);
      markPaymentProcessed(this.state, paymentId);
      this.persist();
      return this.snapshot(userId, botBalance, `✅ Донат ${formatDrops(amount)} зачислен на твой счёт.`);
    });

    await this.editOrSend(chatId, messageId, this.renderCard(snapshot), this.mainKeyboard(snapshot));
  }

  private async withdrawCallback(
    ctx: CallbackContext,
    userId: string,
    mode: WithdrawMode,
  ): Promise<void> {
    await this.safeAnswer(ctx, "Вывожу…");
    const now = this.now();
    const snapshot = await this.exclusive(async () => {
      const botBalance = await this.fetchBalance();
      if (botBalance === null) {
        return this.snapshot(
          userId,
          null,
          "⚠️ Не удалось проверить баланс банка — попробуй ещё раз чуть позже.",
        );
      }
      const accrual = applyAccrual(this.state, now, botBalance, this.config.donate);
      const user = this.state.users[userId];
      if (!user || (userBalanceDrops(this.state, userId) <= 0 && !user.pendingWithdrawal)) {
        if (accrual.days > 0) this.persist();
        return this.snapshot(userId, botBalance, "На счету нет дропсов для вывода.");
      }

      // Resolve a previously failed/uncertain payout first: same idempotency
      // key and amount, so the user is never paid twice.
      if (user.pendingWithdrawal) {
        const pending = user.pendingWithdrawal;
        try {
          await this.bot.transferDrops({
            chat_id: pending.chatId,
            amount: pending.amount,
            description: `Донат Gomo6: вывод ${formatDrops(pending.amount)}`,
            idempotency_key: pending.key,
          });
        } catch (err) {
          this.persist();
          console.error("[donate] pending withdraw failed:", (err as Error).message);
          return this.snapshot(
            userId,
            botBalance,
            `⚠️ Не удалось завершить вывод ${formatDrops(pending.amount)} — попробуй ещё раз, деньги не спишутся дважды.`,
          );
        }
        completePendingWithdrawal(this.state, userId);
        this.persist();
        const after = Math.max(0, botBalance - pending.amount);
        return this.snapshot(userId, after, `✅ Выведено ${formatDrops(pending.amount)}.`);
      }

      const bankLimit = computeBankLimit(botBalance, this.config.donate.reserveMult);
      const plan = planWithdraw(this.state, userId, mode, bankLimit);
      if (plan.amount <= 0) {
        if (accrual.days > 0) this.persist();
        const reserveMult = this.config.donate.reserveMult;
        const notice =
          plan.userBalance <= 0
            ? "На счету нет дропсов для вывода."
            : bankLimit <= 0
              ? `⚠️ Банк пока не может выплатить: после выплаты у него должно остаться ×${reserveMult} от суммы.`
              : "Сумма вывода меньше 1 дропса.";
        return this.snapshot(userId, botBalance, notice);
      }

      const pending = startPendingWithdrawal(this.state, userId, plan.amount, ctx.chatId);
      this.persist();
      try {
        await this.bot.transferDrops({
          chat_id: pending.chatId,
          amount: pending.amount,
          description: `Донат Gomo6: вывод ${formatDrops(pending.amount)}`,
          idempotency_key: pending.key,
        });
      } catch (err) {
        console.error("[donate] withdraw failed:", (err as Error).message);
        return this.snapshot(
          userId,
          botBalance,
          `⚠️ Банк не смог выплатить ${formatDrops(pending.amount)} — попробуй ещё раз чуть позже, деньги не спишутся дважды.`,
        );
      }
      completePendingWithdrawal(this.state, userId);
      this.persist();
      const after = Math.max(0, botBalance - pending.amount);
      const partial =
        plan.amount < plan.requested
          ? ` Банк сейчас может отдать до ${formatDrops(plan.amount)}.`
          : "";
      return this.snapshot(userId, after, `✅ Выведено ${formatDrops(plan.amount)}.${partial}`);
    });
    await this.editOrSend(
      ctx.chatId,
      ctx.callbackQuery.message?.message_id,
      this.renderCard(snapshot),
      this.mainKeyboard(snapshot),
    );
  }

  private async showCardEdit(ctx: CallbackContext, userId: string): Promise<void> {
    const snapshot = await this.refreshSnapshot(userId);
    await this.editOrSend(
      ctx.chatId,
      ctx.callbackQuery.message?.message_id,
      this.renderCard(snapshot),
      this.mainKeyboard(snapshot),
    );
  }

  private async showTopup(ctx: CallbackContext, userId: string): Promise<void> {
    void userId;
    await this.editOrSend(
      ctx.chatId,
      ctx.callbackQuery.message?.message_id,
      this.topupText(),
      this.topupKeyboard(),
    );
  }

  private topupKeyboard(): InlineKeyboardMarkup {
    const buttons: InlineKeyboardButton[] = this.config.donate.amounts.map((amount) => ({
      text: formatDrops(amount),
      callback_data: `dn:pay:${amount}`,
    }));
    const rows = chunkPairs(buttons);
    rows.push([{ text: "Назад", callback_data: "dn:card" }]);
    return { inline_keyboard: rows };
  }

  private topupText(notice?: string): string {
    const lines: string[] = ["<b>Пополнить банк</b>"];
    if (notice) lines.push("", notice);
    lines.push(
      "",
      "Выбери сумму — откроется счёт на оплату в Gomo6.",
      "Донат сразу покупает долю в банке, а её цена растёт каждый день.",
      "",
      "Своя сумма: /donate 100",
    );
    return lines.join("\n");
  }

  private invoiceText(amount: number): string {
    return [
      "<b>Донат в банк Gomo6</b>",
      "",
      `Сумма: <b>${formatDrops(amount)}</b>`,
      "Нажми «Оплатить» и подтверди перевод в Gomo6 — после оплаты сумма станет твоей долей в банке.",
    ].join("\n");
  }

  private invoiceKeyboard(amount: number, paymentId: string): InlineKeyboardMarkup {
    return {
      inline_keyboard: [
        [{ text: `Оплатить ${formatDrops(amount)}`, drops_payment_id: paymentId }],
        [{ text: "Назад", callback_data: "dn:topup" }],
      ],
    };
  }

  /**
   * Creates a single pending payment per user, cancelling the previous donate
   * invoice first. This keeps the backend's per-chat pending cap untouched
   * even if the user taps the top-up screen repeatedly.
   */
  private async createDonatePayment(
    userId: string,
    chatId: string,
    amount: number,
    messageId?: string,
  ): Promise<{ id: string } | { error: string }> {
    const previous = this.donatePayments.get(userId);
    if (previous) {
      this.donatePayments.delete(userId);
      await this.payments.cancel(userId, previous);
    }
    const nonce = randomBytes(4).toString("hex");
    try {
      const payment = await this.payments.create(userId, {
        chat_id: chatId,
        amount,
        description: `Донат в банк Gomo6 — ${formatDrops(amount)}`,
        payload: {
          kind: "donate",
          userId,
          chatId,
          amount,
          ...(messageId ? { messageId } : {}),
        } satisfies DonatePaymentPayload,
        idempotency_key: `donate:${userId}:${nonce}:${amount}`,
        expires_in: this.config.paymentTtlSeconds,
      });
      this.donatePayments.set(userId, payment.id);
      return { id: payment.id };
    } catch (err) {
      const raw = (err as Error).message ?? "";
      console.error(`[donate] create payment failed for amount ${amount}:`, raw);
      return {
        error: /too many pending/i.test(raw)
          ? "⚠️ Слишком много незавершённых счетов — подожди пару минут и попробуй снова."
          : "Не удалось создать счёт на донат — попробуй ещё раз чуть позже.",
      };
    }
  }

  private async showInvoiceForAmount(
    ctx: CallbackContext,
    userId: string,
    rawAmount: string | undefined,
  ): Promise<void> {
    const amount = /^\d+$/.test(rawAmount ?? "") ? Number(rawAmount) : NaN;
    if (!Number.isFinite(amount) || !this.config.donate.amounts.includes(amount)) {
      await this.safeAnswer(ctx, "Нет такой суммы");
      return;
    }
    await this.safeAnswer(ctx, "Создаю счёт…");
    const messageId = ctx.callbackQuery.message?.message_id;
    const result = await this.createDonatePayment(userId, ctx.chatId, amount, messageId);
    if ("error" in result) {
      await this.editOrSend(
        ctx.chatId,
        messageId,
        this.topupText(result.error),
        this.topupKeyboard(),
      );
      return;
    }
    await this.editOrSend(
      ctx.chatId,
      messageId,
      this.invoiceText(amount),
      this.invoiceKeyboard(amount, result.id),
    );
  }

  private async sendInvoice(
    chatId: string,
    userId: string,
    amount: number,
    replyTo?: string,
  ): Promise<void> {
    const result = await this.createDonatePayment(userId, chatId, amount);
    if ("error" in result) {
      await this.bot.sendMessage({
        chat_id: chatId,
        text: result.error,
        reply_to_message_id: replyTo,
      });
      return;
    }
    await this.bot.sendMessage({
      chat_id: chatId,
      text: this.invoiceText(amount),
      parse_mode: "HTML",
      reply_to_message_id: replyTo,
      reply_markup: this.invoiceKeyboard(amount, result.id),
    });
  }

  private async refreshSnapshot(userId: string): Promise<CardSnapshot> {
    const now = this.now();
    return this.exclusive(async () => {
      const botBalance = await this.fetchBalance();
      const accrual = applyAccrual(this.state, now, botBalance, this.config.donate);
      if (accrual.days > 0) this.persist();
      return this.snapshot(userId, botBalance);
    });
  }

  private snapshot(userId: string, botBalance: number | null, notice?: string): CardSnapshot {
    const user = this.state.users[userId];
    const deposited = user?.deposited ?? 0;
    const withdrawn = user?.withdrawn ?? 0;
    const balanceDrops = userBalanceDrops(this.state, userId);
    const liabilities = totalLiabilities(this.state);
    const coverage =
      botBalance === null || liabilities <= 0 ? null : coverageRatio(this.state, botBalance);
    const bankLimit =
      botBalance === null ? 0 : computeBankLimit(botBalance, this.config.donate.reserveMult);
    return {
      userId,
      deposited,
      withdrawn,
      balanceDrops,
      profit: balanceDrops + withdrawn - deposited,
      price: this.state.price,
      botBalance,
      coverage,
      bankLimit,
      withdrawMax: Math.min(balanceDrops, bankLimit),
      notice,
    };
  }

  private renderCard(s: CardSnapshot): string {
    const cfg = this.config.donate;
    const lines: string[] = ["<b>🏦 Донат в банке Gomo6</b>"];
    if (s.notice) lines.push("", s.notice);
    lines.push("");
    if (s.deposited > 0) {
      lines.push(`Ты задонатил: <b>${formatDrops(s.deposited)}</b>`);
      lines.push(`Сейчас на счету: <b>${formatDrops(s.balanceDrops)}</b>`);
      if (s.withdrawn > 0) lines.push(`Выведено: ${formatDrops(s.withdrawn)}`);
      lines.push(
        s.profit >= 0
          ? `Проценты: <b>+${formatDrops(s.profit)}</b>`
          : `Сгорело: <b>${formatDrops(-s.profit)}</b>`,
      );
    } else {
      lines.push("Ты ещё не донатил. Донат покупает долю в банке — её цена растёт каждый день.");
    }
    lines.push("");
    lines.push(`Ставка: <b>${formatPercent(cfg.dailyRate)} в день</b> · пересчёт в 00:00 UTC`);
    lines.push(`Цена доли: ${s.price.toFixed(4).replace(".", ",")} дропса`);
    if (s.botBalance === null) {
      lines.push("Банк: баланс временно недоступен");
    } else {
      const coverage = s.coverage === null ? "—" : `×${s.coverage.toFixed(2).replace(".", ",")}`;
      lines.push(`Банк: ${formatDrops(Math.floor(s.botBalance))} · покрытие ${coverage}`);
      lines.push(this.healthLine(s.coverage));
      lines.push(`Сейчас можно вывести: до <b>${formatDrops(s.withdrawMax)}</b>`);
    }
    lines.push("");
    lines.push(
      `<i>Вывод доступен, если после выплаты у банка останется минимум ×${cfg.reserveMult} от суммы. Если покрытие падает ниже ×1 — часть доли сгорает.</i>`,
    );
    return lines.join("\n");
  }

  private healthLine(coverage: number | null): string {
    if (coverage === null) return "Покрытие: —";
    const cfg = this.config.donate;
    if (coverage >= cfg.healthFull) return "Банк здоров — проценты идут полной ставкой.";
    if (coverage >= cfg.healthThrottle) return "Покрытие снижено — проценты замедлены.";
    if (coverage >= 1) return "Начисление на паузе: банк едва покрывает обязательства.";
    return "Внимание: банк не покрывает обязательства — часть доли сгорит при следующем пересчёте.";
  }

  private mainKeyboard(s: CardSnapshot): InlineKeyboardMarkup {
    const rows: InlineKeyboardButton[][] = [[{ text: "Пополнить", callback_data: "dn:topup" }]];
    if (s.balanceDrops > 0) {
      rows.push([
        { text: "Вывести 25%", callback_data: "dn:wd:25" },
        { text: "Вывести 50%", callback_data: "dn:wd:50" },
      ]);
      const label =
        s.withdrawMax > 0 ? `Вывести всё (${formatDrops(s.withdrawMax)})` : "Вывести всё";
      rows.push([{ text: label, callback_data: "dn:wd:all" }]);
    }
    rows.push([{ text: "Обновить", callback_data: "dn:refresh" }]);
    return { inline_keyboard: rows };
  }

  private async editOrSend(
    chatId: string,
    messageId: string | undefined,
    text: string,
    keyboard: InlineKeyboardMarkup,
  ): Promise<void> {
    if (messageId) {
      try {
        await this.bot.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text,
          parse_mode: "HTML",
          reply_markup: keyboard,
        });
        return;
      } catch (err) {
        console.warn("[donate] edit failed, sending fresh card:", (err as Error).message);
      }
    }
    await this.bot.sendMessage({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      reply_markup: keyboard,
    });
  }

  private async fetchBalance(): Promise<number | null> {
    try {
      const res = await this.bot.getDropsBalance();
      const drops = Number(res?.drops);
      if (!Number.isFinite(drops) || drops < 0) return null;
      return drops;
    } catch (err) {
      console.warn("[donate] getDropsBalance failed:", (err as Error).message);
      return null;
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

  private persist(): void {
    this.store.save(this.state);
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
