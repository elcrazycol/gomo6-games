import { Canvas, type RGB } from "../../render/canvas";
import { CARD_HEIGHT, CARD_WIDTH, drawPlayingCard } from "../../render/cards";
import type { HiLoNotice, HiLoSession } from "./types";

export const HILO_TABLE_WIDTH = 820;
export const HILO_TABLE_HEIGHT = 470;

const COLORS = {
  felt: [10, 62, 46] as RGB,
  feltDark: [6, 43, 33] as RGB,
  feltLine: [24, 102, 76] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
};

function betNoticeLines(notice: HiLoNotice | undefined): [string, string] {
  switch (notice) {
    case "payment_error":
      return ["PAYMENT ERROR", "CHOOSE STAKE BELOW"];
    case "payment_expired":
      return ["PAYMENT EXPIRED", "CHOOSE STAKE BELOW"];
    case "payment_cancelled":
      return ["PAYMENT CANCELLED", "CHOOSE STAKE BELOW"];
    default:
      return ["PLACE YOUR BET", "CHOOSE STAKE BELOW"];
  }
}

/** Draws the Hi-Lo table: one big current card, multiplier and status strip. */
export function renderHiLoTable(session: HiLoSession): Buffer {
  const canvas = new Canvas(HILO_TABLE_WIDTH, HILO_TABLE_HEIGHT);
  canvas.fillRect(0, 0, HILO_TABLE_WIDTH, HILO_TABLE_HEIGHT, COLORS.felt);
  canvas.fillRect(0, HILO_TABLE_HEIGHT - 76, HILO_TABLE_WIDTH, 76, COLORS.feltDark);
  canvas.fillRect(0, HILO_TABLE_HEIGHT - 78, HILO_TABLE_WIDTH, 2, COLORS.gold);
  canvas.strokeRect(18, 16, HILO_TABLE_WIDTH - 36, HILO_TABLE_HEIGHT - 104, COLORS.feltLine, 1);
  canvas.strokeRect(24, 22, HILO_TABLE_WIDTH - 48, HILO_TABLE_HEIGHT - 116, COLORS.feltLine, 1);

  const scale = 2;
  const cardW = CARD_WIDTH * scale;
  const cardH = CARD_HEIGHT * scale;
  const cardX = Math.round((HILO_TABLE_WIDTH - cardW) / 2);
  const cardY = 58;

  canvas.drawText("CURRENT CARD", HILO_TABLE_WIDTH / 2, 26, COLORS.muted, 2, "center");
  if (session.currentCard) {
    drawPlayingCard(canvas, session.currentCard, cardX, cardY, { scale });
  } else {
    canvas.fillRoundedRect(cardX, cardY, cardW, cardH, 10 * scale, COLORS.feltDark, 120);
    canvas.strokeRect(cardX, cardY, cardW, cardH, COLORS.feltLine, 2);
    canvas.drawText("?", HILO_TABLE_WIDTH / 2, cardY + cardH / 2 - 14, COLORS.muted, 4, "center");
  }
  if (session.currentCard) {
    const multiplierText =
      session.streak > 0
        ? `STREAK ${session.streak}   x${session.multiplier.toFixed(2)}`
        : "HIGHER OR LOWER";
    canvas.drawText(
      multiplierText,
      HILO_TABLE_WIDTH / 2,
      342,
      session.streak > 0 ? COLORS.gold : COLORS.cream,
      2,
      "center",
    );
  }

  let line1 = "";
  let line2 = "";
  let line2Color: RGB = COLORS.muted;
  if (session.phase === "bet") {
    [line1, line2] = betNoticeLines(session.notice);
  } else if (session.phase === "awaiting_payment") {
    line1 = `BET ${session.stake} DROPS`;
    line2 = "WAITING FOR PAYMENT";
  } else if (session.phase === "player") {
    line1 = `BET ${session.stake} DROPS`;
    line2 = "PICK HIGHER OR LOWER";
  } else if (session.phase === "done") {
    line1 = `BET ${session.stake} DROPS`;
    if (session.notice === "payout_error") {
      line1 = "PAYOUT ERROR";
      line2 = "PLEASE TRY AGAIN LATER";
    } else if (session.result === "cashout") {
      const profit = (session.payout ?? 0) - session.stake;
      line2 = `CASHED OUT +${profit}`;
      line2Color = COLORS.gold;
    } else if (session.result === "tie") {
      line2 = `SAME RANK - YOU LOSE ${session.stake}`;
    } else {
      line2 = `WRONG CARD - YOU LOSE ${session.stake}`;
    }
  }

  canvas.drawText(line1, HILO_TABLE_WIDTH / 2, HILO_TABLE_HEIGHT - 58, COLORS.cream, 2, "center");
  if (line2) {
    canvas.drawText(line2, HILO_TABLE_WIDTH / 2, HILO_TABLE_HEIGHT - 34, line2Color, 2, "center");
  }
  return canvas.toPng();
}
