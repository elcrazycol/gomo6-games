import type { Card } from "../deck";
import type { PokerResult } from "./engine";

export type PokerPhase = "bet" | "draw" | "done";

export type PokerNotice =
  | "payment_error"
  | "payment_expired"
  | "payment_cancelled"
  | "payout_error";

export interface PokerSession {
  id: string;
  chatId: string;
  messageId: string;
  userId: string;
  phase: PokerPhase;
  stake: number;
  deck: Card[];
  /** Player's five cards (current, after the draw once phase is done). */
  player: Card[];
  /** Dealer's five cards (hidden during draw, current after showdown). */
  dealer: Card[];
  /** Which of the player's five cards are kept on DRAW. */
  held: boolean[];
  result?: PokerResult;
  payout?: number;
  notice?: PokerNotice;
  betSeq: number;
  round: number;
  /** stake → pending payment id for the bet buttons (direct payment UX). */
  betPayments?: Map<number, string>;
  busy?: boolean;
}

export interface PokerPaymentPayload {
  game: "poker";
  gameId: string;
  stake: number;
}

export interface PokerPaymentUpdate {
  id?: string;
  status?: string;
  payload?: unknown;
}
