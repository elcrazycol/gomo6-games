import type { DiceChoice } from "./engine";

export type DicePhase = "bet" | "player" | "done";

export type DiceResult = "win" | "lose";

export type DiceNotice =
  | "payment_error"
  | "payment_expired"
  | "payment_cancelled"
  | "payout_error";

export interface DiceSession {
  id: string;
  chatId: string;
  messageId: string;
  userId: string;
  phase: DicePhase;
  stake: number;
  choice?: DiceChoice;
  dice?: [number, number];
  sum?: number;
  result?: DiceResult;
  payout?: number;
  notice?: DiceNotice;
  betSeq: number;
  round: number;
  /** stake → pending payment id for the bet buttons (direct payment UX). */
  betPayments?: Map<number, string>;
  busy?: boolean;
}

export interface DicePaymentPayload {
  game: "dice";
  gameId: string;
  stake: number;
}

export interface DicePaymentUpdate {
  id?: string;
  status?: string;
  payload?: unknown;
}
