import { Canvas, type RGB } from "../../render/canvas";
import { CARD_HEIGHT, CARD_WIDTH, drawPlayingCard } from "../../render/cards";
import type { Card } from "./engine";
import type { BaccaratNotice, BaccaratSession } from "./types";

export const BACCARAT_TABLE_WIDTH = 820;
export const BACCARAT_TABLE_HEIGHT = 470;

const COLORS = {
  felt: [10, 62, 46] as RGB,
  feltDark: [6, 43, 33] as RGB,
  feltLine: [24, 102, 76] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
};

const CARD_GAP = 12;

function drawHand(canvas: Canvas, cards: readonly Card[], y: number): void {
  if (cards.length === 0) return;
  const step = CARD_WIDTH + CARD_GAP;
  const totalWidth = CARD_WIDTH + step * (cards.length - 1);
  const startX = Math.round((BACCARAT_TABLE_WIDTH - totalWidth) / 2);
  for (let i = 0; i < cards.length; i++) {
    drawPlayingCard(canvas, cards[i], startX + i * step, y);
  }
}

function drawSlots(canvas: Canvas, y: number): void {
  for (let i = 0; i < 2; i++) {
    const x = BACCARAT_TABLE_WIDTH / 2 - CARD_WIDTH - 14 + i * (CARD_WIDTH + 28);
    canvas.strokeRect(x, y, CARD_WIDTH, CARD_HEIGHT, COLORS.feltLine, 2);
  }
}

function noticeLines(notice: BaccaratNotice | undefined): [string, string] {
  switch (notice) {
    case "payment_error":
      return ["PAYMENT ERROR", "CHOOSE STAKE BELOW"];
    case "payment_expired":
      return ["PAYMENT EXPIRED", "CHOOSE STAKE BELOW"];
    case "payment_cancelled":
      return ["PAYMENT CANCELLED", "CHOOSE STAKE BELOW"];
    default:
      return ["PLACE YOUR BET", "PICK PLAYER / BANKER / TIE"];
  }
}

/** Draws the baccarat table: banker and player hands plus a status strip. */
export function renderBaccaratTable(session: BaccaratSession): Buffer {
  const canvas = new Canvas(BACCARAT_TABLE_WIDTH, BACCARAT_TABLE_HEIGHT);
  canvas.fillRect(0, 0, BACCARAT_TABLE_WIDTH, BACCARAT_TABLE_HEIGHT, COLORS.felt);
  canvas.fillRect(0, BACCARAT_TABLE_HEIGHT - 76, BACCARAT_TABLE_WIDTH, 76, COLORS.feltDark);
  canvas.fillRect(0, BACCARAT_TABLE_HEIGHT - 78, BACCARAT_TABLE_WIDTH, 2, COLORS.gold);
  canvas.strokeRect(18, 16, BACCARAT_TABLE_WIDTH - 36, BACCARAT_TABLE_HEIGHT - 104, COLORS.feltLine, 1);
  canvas.strokeRect(24, 22, BACCARAT_TABLE_WIDTH - 48, BACCARAT_TABLE_HEIGHT - 116, COLORS.feltLine, 1);

  // Banker area.
  canvas.drawText(
    session.banker.length > 0 ? `BANKER  ${session.bankerTotal}` : "BANKER",
    BACCARAT_TABLE_WIDTH / 2,
    28,
    COLORS.cream,
    2,
    "center",
  );
  if (session.banker.length > 0) {
    drawHand(canvas, session.banker, 54);
  } else {
    drawSlots(canvas, 54);
  }

  // Player area.
  canvas.drawText(
    session.player.length > 0 ? `PLAYER  ${session.playerTotal}` : "PLAYER",
    BACCARAT_TABLE_WIDTH / 2,
    206,
    COLORS.gold,
    2,
    "center",
  );
  if (session.player.length > 0) {
    drawHand(canvas, session.player, 230);
  } else {
    drawSlots(canvas, 230);
  }

  let line1 = "";
  let line2 = "";
  let line2Color: RGB = COLORS.muted;
  if (session.phase === "bet") {
    [line1, line2] = noticeLines(session.notice);
  } else {
    line1 = `BET ${session.stake} DROPS / ${session.bet.toUpperCase()}`;
    if (session.notice === "payout_error") {
      line1 = "PAYOUT ERROR";
      line2 = "PLEASE TRY AGAIN LATER";
    } else {
      const profit = (session.payout ?? 0) - session.stake;
      if (profit > 0) {
        line2 = session.natural ? `NATURAL! +${profit}` : `YOU WIN +${profit}`;
        line2Color = COLORS.gold;
      } else if (profit === 0) {
        line2 = "PUSH - STAKE RETURNED";
      } else {
        line2 = `YOU LOSE ${session.stake}`;
      }
    }
  }

  canvas.drawText(line1, BACCARAT_TABLE_WIDTH / 2, BACCARAT_TABLE_HEIGHT - 58, COLORS.cream, 2, "center");
  if (line2) {
    canvas.drawText(line2, BACCARAT_TABLE_WIDTH / 2, BACCARAT_TABLE_HEIGHT - 34, line2Color, 2, "center");
  }
  return canvas.toPng();
}
