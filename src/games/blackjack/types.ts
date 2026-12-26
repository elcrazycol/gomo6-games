import type { Card, RoundResult } from "./engine";

export type BlackjackPhase = "bet" | "awaiting_payment" | "player" | "done";

export type BlackjackNotice =
  | "payment_error"
  | "payment_expired"
  | "payment_cancelled"
  | "payout_error";

export interface BlackjackSession {
  id: string;
  chatId: string;
  messageId: string;
  userId: string;
  phase: BlackjackPhase;
  stake: number;
  deck: Card[];
  player: Card[];
  dealer: Card[];
  dealerRevealed: boolean;
  paymentId?: string;
  betSeq: number;
  round: number;
  result?: RoundResult;
  payout?: number;
  notice?: BlackjackNotice;
  /** stake → pending payment id for the bet buttons (direct payment UX). */
  betPayments?: Map<number, string>;
  busy?: boolean;
}

export interface DropsPaymentPayload {
  game: "blackjack";
  gameId: string;
  stake: number;
}

export interface DropsPaymentUpdate {
  id?: string;
  status?: string;
  amount?: number;
  payload?: unknown;
}
