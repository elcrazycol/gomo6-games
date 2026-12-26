import { Canvas, type RGB } from "../../render/canvas";
import { CARD_HEIGHT, CARD_WIDTH, drawPlayingCard } from "../../render/cards";
import { handTotal, type Card } from "./engine";
import type { BlackjackNotice, BlackjackSession } from "./types";

export const BLACKJACK_TABLE_WIDTH = 820;
export const BLACKJACK_TABLE_HEIGHT = 470;

const COLORS = {
  felt: [10, 62, 46] as RGB,
  feltDark: [6, 43, 33] as RGB,
  feltLine: [24, 102, 76] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
};

function drawHand(canvas: Canvas, cards: readonly Card[], y: number, faceDownIndex = -1): void {
  if (cards.length === 0) return;
  const maxWidth = 640;
  const step =
    cards.length === 1
      ? CARD_WIDTH
      : Math.min(CARD_WIDTH - 8, Math.floor((maxWidth - CARD_WIDTH) / (cards.length - 1)));
  const totalWidth = CARD_WIDTH + step * (cards.length - 1);
  const startX = Math.round((BLACKJACK_TABLE_WIDTH - totalWidth) / 2);
  for (let i = 0; i < cards.length; i++) {
    drawPlayingCard(canvas, cards[i], startX + i * step, y, i === faceDownIndex);
  }
}

function noticeLines(notice: BlackjackNotice | undefined): [string, string] {
  switch (notice) {
    case "payment_error":
      return ["PAYMENT ERROR", "CHOOSE STAKE BELOW"];
    case "payment_expired":
      return ["PAYMENT EXPIRED", "CHOOSE STAKE BELOW"];
    case "payment_cancelled":
      return ["PAYMENT CANCELLED", "CHOOSE STAKE BELOW"];
    case "payout_error":
      return ["PAYOUT ERROR", "PLEASE TRY AGAIN LATER"];
    default:
      return ["PLACE YOUR BET", "CHOOSE STAKE BELOW"];
  }
}

/** Draws the whole blackjack table into a PNG. Only cards, totals, stake and status — no captions. */
export function renderBlackjackTable(session: BlackjackSession): Buffer {
  const canvas = new Canvas(BLACKJACK_TABLE_WIDTH, BLACKJACK_TABLE_HEIGHT);
  canvas.fillRect(0, 0, BLACKJACK_TABLE_WIDTH, BLACKJACK_TABLE_HEIGHT, COLORS.felt);
  canvas.fillRect(0, BLACKJACK_TABLE_HEIGHT - 76, BLACKJACK_TABLE_WIDTH, 76, COLORS.feltDark);
  canvas.fillRect(0, BLACKJACK_TABLE_HEIGHT - 78, BLACKJACK_TABLE_WIDTH, 2, COLORS.gold);
  canvas.strokeRect(18, 16, BLACKJACK_TABLE_WIDTH - 36, BLACKJACK_TABLE_HEIGHT - 104, COLORS.feltLine, 1);
  canvas.strokeRect(24, 22, BLACKJACK_TABLE_WIDTH - 48, BLACKJACK_TABLE_HEIGHT - 116, COLORS.feltLine, 1);

  const playerTotal = handTotal(session.player);
  const dealerTotal = handTotal(session.dealer);
  const visibleDealer = session.dealerRevealed
    ? dealerTotal
    : session.dealer.length > 0
      ? handTotal(session.dealer.slice(0, 1))
      : 0;

  // Dealer area.
  canvas.drawText(
    session.dealer.length > 0
      ? `DEALER  ${visibleDealer}${session.dealerRevealed ? "" : "+"}`
      : "DEALER",
    BLACKJACK_TABLE_WIDTH / 2,
    34,
    COLORS.cream,
    2,
    "center",
  );
  if (session.dealer.length > 0) {
    drawHand(canvas, session.dealer, 62, session.dealerRevealed ? -1 : 1);
  } else {
    for (let i = 0; i < 2; i++) {
      const x = BLACKJACK_TABLE_WIDTH / 2 - CARD_WIDTH - 14 + i * (CARD_WIDTH + 28);
      canvas.strokeRect(x, 62, CARD_WIDTH, CARD_HEIGHT, COLORS.feltLine, 2);
    }
  }

  // Player area.
  canvas.drawText(
    session.player.length > 0 ? `YOU  ${playerTotal}` : "YOU",
    BLACKJACK_TABLE_WIDTH / 2,
    214,
    COLORS.gold,
    2,
    "center",
  );
  if (session.player.length > 0) {
    drawHand(canvas, session.player, 242);
  } else {
    for (let i = 0; i < 2; i++) {
      const x = BLACKJACK_TABLE_WIDTH / 2 - CARD_WIDTH - 14 + i * (CARD_WIDTH + 28);
      canvas.strokeRect(x, 242, CARD_WIDTH, CARD_HEIGHT, COLORS.feltLine, 2);
    }
  }

  // Bottom status strip.
  let line1 = "";
  let line2 = "";
  let line2Color: RGB = COLORS.muted;
  if (session.phase === "bet") {
    [line1, line2] = noticeLines(session.notice);
  } else if (session.phase === "awaiting_payment") {
    line1 = `BET ${session.stake} DROPS`;
    line2 = "WAITING FOR PAYMENT";
  } else if (session.phase === "player") {
    line1 = `BET ${session.stake} DROPS`;
    line2 = playerTotal === 21 ? "BLACKJACK!" : "HIT OR STAND";
    if (playerTotal === 21) line2Color = COLORS.gold;
  } else if (session.phase === "done") {
    line1 = `BET ${session.stake} DROPS`;
    const profit = session.payout ? session.payout - session.stake : 0;
    switch (session.result) {
      case "blackjack":
        line2 = `BLACKJACK! +${profit}`;
        line2Color = COLORS.gold;
        break;
      case "win":
        line2 = `YOU WIN +${profit}`;
        line2Color = COLORS.gold;
        break;
      case "push":
        line2 = "PUSH - STAKE RETURNED";
        break;
      case "bust":
        line2 = `BUST! YOU LOSE ${session.stake}`;
        break;
      default:
        line2 = `DEALER WINS - YOU LOSE ${session.stake}`;
        break;
    }
    if (session.notice === "payout_error") {
      const errorLines = noticeLines("payout_error");
      line1 = errorLines[0];
      line2 = errorLines[1];
      line2Color = COLORS.muted;
    }
  }

  canvas.drawText(line1, BLACKJACK_TABLE_WIDTH / 2, BLACKJACK_TABLE_HEIGHT - 58, COLORS.cream, 2, "center");
  if (line2) {
    canvas.drawText(line2, BLACKJACK_TABLE_WIDTH / 2, BLACKJACK_TABLE_HEIGHT - 34, line2Color, 2, "center");
  }
  return canvas.toPng();
}
