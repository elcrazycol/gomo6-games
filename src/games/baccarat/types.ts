import type { BaccaratBet, BaccaratResult, Card } from "./engine";

export type BaccaratPhase = "bet" | "done";

export type BaccaratNotice =
  | "payment_error"
  | "payment_expired"
  | "payment_cancelled"
  | "payout_error";

export interface BaccaratSession {
  id: string;
  chatId: string;
  messageId: string;
  userId: string;
  phase: BaccaratPhase;
  stake: number;
  bet: BaccaratBet;
  deck: Card[];
  player: Card[];
  banker: Card[];
  playerTotal?: number;
  bankerTotal?: number;
  natural?: boolean;
  result?: BaccaratResult;
  payout?: number;
  notice?: BaccaratNotice;
  betSeq: number;
  round: number;
  /** stake → pending payment id for the bet buttons (direct payment UX). */
  betPayments?: Map<number, string>;
  busy?: boolean;
}

export interface BaccaratPaymentPayload {
  game: "baccarat";
  gameId: string;
  stake: number;
  bet: BaccaratBet;
}

export interface BaccaratPaymentUpdate {
  id?: string;
  status?: string;
  payload?: unknown;
}
