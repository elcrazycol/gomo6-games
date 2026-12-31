import type { TowerPresetKey } from "./engine";

export type TowerPhase = "bet" | "player" | "done";

export type TowerResult = "cashout" | "lose";

export type TowerNotice =
  | "payment_error"
  | "payment_expired"
  | "payment_cancelled"
  | "payout_error";

export interface TowerSession {
  id: string;
  chatId: string;
  messageId: string;
  userId: string;
  phase: TowerPhase;
  stake: number;
  preset: TowerPresetKey;
  /** Trap door indices for every floor (bottom to top). */
  traps: number[][];
  /** Door chosen on each safely passed floor (bottom to top). */
  opened: number[];
  /** Floor index where the player hit a trap. */
  hitFloor?: number;
  /** Door index that triggered the trap. */
  hitDoor?: number;
  result?: TowerResult;
  payout?: number;
  notice?: TowerNotice;
  betSeq: number;
  round: number;
  /** stake → pending payment id for the bet buttons (direct payment UX). */
  betPayments?: Map<number, string>;
  busy?: boolean;
}

export interface TowerPaymentPayload {
  game: "tower";
  gameId: string;
  stake: number;
  preset: TowerPresetKey;
}

export interface TowerPaymentUpdate {
  id?: string;
  status?: string;
  payload?: unknown;
}
