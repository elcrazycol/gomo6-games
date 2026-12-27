export type MinesPhase = "bet" | "player" | "done";

export type MinesResult = "cashout" | "lose";

export type MinesNotice =
  | "payment_error"
  | "payment_expired"
  | "payment_cancelled"
  | "payout_error";

export interface MinesSession {
  id: string;
  chatId: string;
  messageId: string;
  userId: string;
  phase: MinesPhase;
  stake: number;
  mines: number;
  /** Indices (0..24) of the hidden mines for this round. */
  mineCells: number[];
  /** Indices of safely opened cells in opening order. */
  opened: number[];
  /** Cell that triggered the mine on bust (for rendering). */
  hitCell?: number;
  result?: MinesResult;
  payout?: number;
  notice?: MinesNotice;
  betSeq: number;
  round: number;
  /** stake → pending payment id for the bet buttons (direct payment UX). */
  betPayments?: Map<number, string>;
  busy?: boolean;
}

export interface MinesPaymentPayload {
  game: "mines";
  gameId: string;
  stake: number;
  mines: number;
}

export interface MinesPaymentUpdate {
  id?: string;
  status?: string;
  payload?: unknown;
}
