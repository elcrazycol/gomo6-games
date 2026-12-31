export type LimboPhase = "bet" | "done";

export type LimboNotice =
  | "payment_error"
  | "payment_expired"
  | "payment_cancelled"
  | "payout_error";

export interface LimboSession {
  id: string;
  chatId: string;
  messageId: string;
  userId: string;
  phase: LimboPhase;
  stake: number;
  /** Selected target multiplier. */
  target: number;
  /** Rolled multiplier for the finished round. */
  roll?: number;
  win?: boolean;
  payout?: number;
  notice?: LimboNotice;
  betSeq: number;
  round: number;
  /** stake → pending payment id for the bet buttons (direct payment UX). */
  betPayments?: Map<number, string>;
  busy?: boolean;
}

export interface LimboPaymentPayload {
  game: "limbo";
  gameId: string;
  stake: number;
  target: number;
}

export interface LimboPaymentUpdate {
  id?: string;
  status?: string;
  payload?: unknown;
}
