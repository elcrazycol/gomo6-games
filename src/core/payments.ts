import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Bot, BotDropsPayment, CreateDropsPaymentParams } from "@gomo6/bot";
import type { GamesConfig } from "../config";
import { formatDrops } from "../utils/drops";

/** Backend cap for pending bot payments per bot+payer pair. */
const MAX_TRACKED_PENDING = 5;

interface PendingState {
  version: 1;
  pending: Record<string, string[]>;
}

export interface BetPaymentSession {
  id: string;
  chatId: string;
  userId: string;
  betSeq: number;
  betPayments?: Map<number, string>;
}

/**
 * Tracks pending drops payment requests created by the bot for each user.
 * Every new bet screen cancels the user's previous pending requests so the
 * backend pending cap (5) is never hit and old stake buttons cannot race the
 * current table.
 */
export class PaymentRegistry {
  private readonly pending = new Map<string, string[]>();

  constructor(
    private readonly bot: Bot,
    private readonly storePath?: string,
  ) {
    if (this.storePath) this.load();
  }

  private load(): void {
    if (!this.storePath) return;
    try {
      const raw = JSON.parse(readFileSync(this.storePath, "utf8")) as Partial<PendingState>;
      if (!raw.pending || typeof raw.pending !== "object") return;
      for (const [userId, ids] of Object.entries(raw.pending)) {
        if (!Array.isArray(ids)) continue;
        const clean = ids.filter((id): id is string => typeof id === "string").slice(-MAX_TRACKED_PENDING);
        if (clean.length > 0) this.pending.set(userId, clean);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") {
        console.warn(`[payments] failed to read ${this.storePath}:`, (err as Error).message);
      }
    }
  }

  private save(): void {
    if (!this.storePath) return;
    try {
      const state: PendingState = { version: 1, pending: {} };
      for (const [userId, ids] of this.pending) {
        if (ids.length > 0) state.pending[userId] = ids;
      }
      mkdirSync(dirname(this.storePath), { recursive: true });
      const tmp = `${this.storePath}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
      renameSync(tmp, this.storePath);
    } catch (err) {
      console.warn("[payments] failed to save pending payments:", (err as Error).message);
    }
  }

  private list(userId: string): string[] {
    return this.pending.get(userId) ?? [];
  }

  private track(userId: string, paymentId: string): void {
    const next = [...this.list(userId), paymentId].slice(-MAX_TRACKED_PENDING);
    this.pending.set(userId, next);
    this.save();
  }

  forget(userId: string, paymentId: string | undefined): void {
    if (!paymentId) return;
    const next = this.list(userId).filter((id) => id !== paymentId);
    if (next.length > 0) this.pending.set(userId, next);
    else this.pending.delete(userId);
    this.save();
  }

  async create(userId: string, params: CreateDropsPaymentParams): Promise<BotDropsPayment> {
    while (this.list(userId).length >= MAX_TRACKED_PENDING) {
      const oldest = this.list(userId)[0];
      if (!oldest) break;
      await this.cancel(userId, oldest);
    }
    const payment = await this.bot.createDropsPayment(params);
    this.track(userId, payment.id);
    return payment;
  }

  async cancel(userId: string, paymentId: string): Promise<void> {
    this.forget(userId, paymentId);
    try {
      await this.bot.cancelDropsPayment({ payment_id: paymentId });
    } catch {
      /* already resolved or expired */
    }
  }

  async cancelAll(userId: string): Promise<void> {
    const ids = this.list(userId);
    this.pending.delete(userId);
    this.save();
    await Promise.all(
      ids.map((id) =>
        this.bot.cancelDropsPayment({ payment_id: id }).catch(() => undefined),
      ),
    );
  }
}

interface PrepareOptions {
  game: string;
  description: string;
  /** Extra fields merged into each payment payload (e.g. Mines difficulty). */
  extraPayload?: Record<string, unknown>;
}

/**
 * Pre-creates one payment request per configured stake and returns stake →
 * paymentId. Stake buttons in the game keyboard can then carry
 * `drops_payment_id` directly, so tapping a stake opens the payment sheet
 * without an intermediate "pay" screen.
 */
export async function prepareStakePayments(
  registry: PaymentRegistry,
  config: GamesConfig,
  session: BetPaymentSession,
  options: PrepareOptions,
): Promise<Map<number, string>> {
  await registry.cancelAll(session.userId);
  session.betSeq++;
  const seq = session.betSeq;

  const entries = await Promise.all(
    config.stakes.map(async (stake) => {
      try {
        const payment = await registry.create(session.userId, {
          chat_id: session.chatId,
          amount: stake,
          description: `${options.description} — ставка ${formatDrops(stake)}`,
          payload: {
            game: options.game,
            gameId: session.id,
            stake,
            ...(options.extraPayload ?? {}),
          },
          idempotency_key: `${options.game}:${session.id}:bet:${seq}:${stake}`,
          expires_in: config.paymentTtlSeconds,
        });
        return [stake, payment.id] as const;
      } catch (err) {
        console.error(
          `[${options.game}] create payment failed for stake ${stake}:`,
          (err as Error).message,
        );
        return null;
      }
    }),
  );

  const map = new Map<number, string>();
  for (const entry of entries) {
    if (entry) map.set(entry[0], entry[1]);
  }
  return map;
}
