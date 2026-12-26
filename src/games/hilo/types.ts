import type { Card } from "../deck";

export type HiLoPhase = "bet" | "awaiting_payment" | "player" | "done";

export type HiLoResult = "cashout" | "lose" | "tie";

export type HiLoNotice =
  | "payment_error"
  | "payment_expired"
  | "payment_cancelled"
  | "payout_error";

export interface HiLoSession {
  id: string;
  chatId: string;
  messageId: string;
  userId: string;
  phase: HiLoPhase;
  stake: number;
  deck: Card[];
  currentCard?: Card;
  streak: number;
  multiplier: number;
  betSeq: number;
  round: number;
  paymentId?: string;
  result?: HiLoResult;
  payout?: number;
  notice?: HiLoNotice;
  /** stake → pending payment id for the bet buttons (direct payment UX). */
  betPayments?: Map<number, string>;
  busy?: boolean;
}

export interface HiLoPaymentPayload {
  game: "hilo";
  gameId: string;
  stake: number;
}

export interface HiLoPaymentUpdate {
  id?: string;
  status?: string;
  payload?: unknown;
}
