export type CrashPhase = "bet" | "flying" | "done";

export type CrashResult = "cashout" | "crash";

export type CrashNotice =
  | "payment_error"
  | "payment_expired"
  | "payment_cancelled"
  | "payout_error";

export interface CrashSession {
  id: string;
  chatId: string;
  messageId: string;
  userId: string;
  phase: CrashPhase;
  stake: number;
  /** Crash point generated for the current round. */
  crashPoint?: number;
  /** Clock timestamp when the rocket took off. */
  startedAt?: number;
  /** Clock timestamp when the rocket crashes. */
  crashAtMs?: number;
  /** Current/final multiplier for rendering. */
  multiplier?: number;
  result?: CrashResult;
  cashedOutMultiplier?: number;
  payout?: number;
  notice?: CrashNotice;
  betSeq: number;
  round: number;
  /** stake → pending payment id for the bet buttons (direct payment UX). */
  betPayments?: Map<number, string>;
}

export interface CrashPaymentPayload {
  game: "crash";
  gameId: string;
  stake: number;
}

export interface CrashPaymentUpdate {
  id?: string;
  status?: string;
  payload?: unknown;
}
