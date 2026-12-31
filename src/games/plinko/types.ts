import type { PlinkoRisk } from "./engine";

export type PlinkoPhase = "bet" | "dropping" | "done";

export type PlinkoNotice =
  | "payment_error"
  | "payment_expired"
  | "payment_cancelled"
  | "payout_error";

export interface PlinkoSession {
  id: string;
  chatId: string;
  messageId: string;
  userId: string;
  phase: PlinkoPhase;
  stake: number;
  risk: PlinkoRisk;
  /** 12 bounce directions: 0 = left, 1 = right. */
  steps: number[];
  /** Final bucket index 0..12. */
  bucket?: number;
  /** Multiplier of the landed bucket. */
  multiplier?: number;
  payout?: number;
  notice?: PlinkoNotice;
  betSeq: number;
  round: number;
  /** stake → pending payment id for the bet buttons (direct payment UX). */
  betPayments?: Map<number, string>;
  busy?: boolean;
}

export interface PlinkoPaymentPayload {
  game: "plinko";
  gameId: string;
  stake: number;
  risk: PlinkoRisk;
}

export interface PlinkoPaymentUpdate {
  id?: string;
  status?: string;
  payload?: unknown;
}
