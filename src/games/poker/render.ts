import { Canvas, type RGB } from "../../render/canvas";
import { CARD_HEIGHT, CARD_WIDTH, drawPlayingCard } from "../../render/cards";
import { evaluatePokerHand, pokerHandLabel } from "./engine";
import type { PokerNotice, PokerSession } from "./types";

export const POKER_TABLE_WIDTH = 900;
export const POKER_TABLE_HEIGHT = 640;

const COLORS = {
  outer: [4, 26, 20] as RGB,
  gold: [246, 196, 83] as RGB,
  goldDim: [136, 112, 52] as RGB,
  felt: [10, 62, 46] as RGB,
  feltLight: [16, 82, 62] as RGB,
  feltLine: [24, 102, 76] as RGB,
  feltDark: [6, 43, 33] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
  white: [250, 249, 245] as RGB,
  shadow: [3, 28, 21] as RGB,
  red: [216, 52, 60] as RGB,
  black: [25, 28, 32] as RGB,
  chip: [180, 70, 52] as RGB,
  chipLight: [236, 196, 122] as RGB,
};

const CARD_SCALE = 1.45;
const CARD_DRAW_WIDTH = CARD_WIDTH * CARD_SCALE;
const CARD_DRAW_HEIGHT = CARD_HEIGHT * CARD_SCALE;
const CARD_GAP = 14;
const ROW_WIDTH = CARD_DRAW_WIDTH * 5 + CARD_GAP * 4;
const ROW_X = Math.round((POKER_TABLE_WIDTH - ROW_WIDTH) / 2);
const DEALER_Y = 52;
const PLAYER_Y = 322;
const STATUS_TOP = 534;

function cardX(index: number): number {
  return Math.round(ROW_X + index * (CARD_DRAW_WIDTH + CARD_GAP));
}

function drawDiamond(canvas: Canvas, cx: number, cy: number, r: number, color: RGB): void {
  canvas.fillPolygon(
    [
      [cx, cy - r],
      [cx + r, cy],
      [cx, cy + r],
      [cx - r, cy],
    ],
    color,
  );
}

function drawEmptySlot(canvas: Canvas, x: number, y: number): void {
  canvas.fillRoundedRect(x, y, CARD_DRAW_WIDTH, CARD_DRAW_HEIGHT, 14, COLORS.feltDark);
  canvas.strokeRoundedRect(x, y, CARD_DRAW_WIDTH, CARD_DRAW_HEIGHT, 14, COLORS.feltLine, 2);
  drawDiamond(canvas, x + CARD_DRAW_WIDTH / 2, y + CARD_DRAW_HEIGHT / 2, 16, COLORS.feltLine);
}

function drawCardBack(canvas: Canvas, x: number, y: number): void {
  drawPlayingCard(canvas, { rank: 1, suit: 0 }, x, y, { faceDown: true, scale: CARD_SCALE });
}

function betNoticeLines(notice: PokerNotice | undefined): [string, string] {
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

function drawPot(canvas: Canvas, stake: number): void {
  const lineY = 276;
  if (stake > 0) {
    const label = `POT ${stake} DROPS`;
    const labelWidth = canvas.textWidth(label, 2);
    const totalWidth = 30 + 12 + labelWidth;
    const startX = (POKER_TABLE_WIDTH - totalWidth) / 2;
    const chipX = startX + 15;
    canvas.fillRect(100, lineY, Math.max(0, startX - 16 - 100), 2, COLORS.goldDim);
    canvas.fillRect(startX + totalWidth + 16, lineY, Math.max(0, POKER_TABLE_WIDTH - 100 - (startX + totalWidth + 16)), 2, COLORS.goldDim);
    canvas.fillCircle(chipX, lineY + 2, 15, COLORS.shadow);
    canvas.fillCircle(chipX - 2, lineY, 14, COLORS.chip);
    canvas.fillCircle(chipX - 2, lineY, 9, COLORS.chipLight);
    canvas.fillCircle(chipX - 2, lineY, 3, COLORS.chip);
    canvas.drawText(label, startX + 42, lineY - 7, COLORS.gold, 2, "left");
  } else {
    canvas.fillRect(100, lineY, 290, 2, COLORS.goldDim);
    canvas.fillRect(510, lineY, 290, 2, COLORS.goldDim);
    drawDiamond(canvas, 450, lineY + 1, 8, COLORS.goldDim);
    drawDiamond(canvas, 412, lineY + 1, 4, COLORS.goldDim);
    drawDiamond(canvas, 488, lineY + 1, 4, COLORS.goldDim);
  }
}

/** Renders the heads-up video poker table: dealer hand, player hand, holds and status. */
export function renderPokerTable(session: PokerSession): Buffer {
  const W = POKER_TABLE_WIDTH;
  const H = POKER_TABLE_HEIGHT;
  const canvas = new Canvas(W, H);
  canvas.fillRect(0, 0, W, H, COLORS.outer);

  // Gold-trimmed rounded table.
  canvas.fillRoundedRect(16, 16, W - 32, H - 32, 38, COLORS.goldDim);
  canvas.fillRoundedRect(19, 19, W - 38, H - 38, 35, COLORS.outer);
  canvas.fillRoundedRect(23, 23, W - 46, STATUS_TOP - 23, 30, COLORS.felt);
  canvas.fillRoundedRect(23, STATUS_TOP - 28, W - 46, H - 46 - (STATUS_TOP - 28), 28, COLORS.feltDark);
  canvas.strokeRoundedRect(23, 23, W - 46, STATUS_TOP - 23, 30, COLORS.goldDim, 2);

  // Subtle felt texture dots.
  for (let y = 40; y < STATUS_TOP - 30; y += 46) {
    for (let x = 46 + ((y / 46) % 2) * 23; x < W - 40; x += 46) {
      canvas.fillCircle(x, y, 1.2, COLORS.feltLine, 90);
    }
  }
  // Decorative corner diamonds.
  for (const [cx, cy] of [
    [42, 42],
    [W - 42, 42],
    [42, STATUS_TOP - 36],
    [W - 42, STATUS_TOP - 36],
  ] as Array<[number, number]>) {
    drawDiamond(canvas, cx, cy, 6, COLORS.goldDim);
  }

  const showingDealer = session.phase === "done";
  const playerHandLabel =
    session.phase === "bet" ? "" : pokerHandLabel(evaluatePokerHand(session.player));
  const dealerHandLabel =
    session.phase === "done" ? pokerHandLabel(evaluatePokerHand(session.dealer)) : "";

  canvas.drawText(
    dealerHandLabel ? `DEALER  ${dealerHandLabel}` : "DEALER",
    W / 2,
    32,
    COLORS.cream,
    2,
    "center",
  );
  canvas.drawText(
    playerHandLabel ? `YOU  ${playerHandLabel}` : "YOU",
    W / 2,
    302,
    COLORS.gold,
    2,
    "center",
  );

  drawPot(canvas, session.phase === "bet" ? 0 : session.stake);

  for (let i = 0; i < 5; i++) {
    const x = cardX(i);
    if (session.phase === "bet" || !showingDealer) {
      drawCardBack(canvas, x, DEALER_Y);
    } else {
      drawPlayingCard(canvas, session.dealer[i], x, DEALER_Y, { scale: CARD_SCALE });
    }

    if (session.phase === "bet") {
      drawEmptySlot(canvas, x, PLAYER_Y);
      continue;
    }
    const card = session.player[i];
    if (!card) {
      drawEmptySlot(canvas, x, PLAYER_Y);
      continue;
    }
    drawPlayingCard(canvas, card, x, PLAYER_Y, { scale: CARD_SCALE });
    if (session.phase === "draw" && session.held[i]) {
      canvas.strokeRoundedRect(
        x - 4,
        PLAYER_Y - 4,
        CARD_DRAW_WIDTH + 8,
        CARD_DRAW_HEIGHT + 8,
        17,
        COLORS.gold,
        4,
      );
      canvas.drawText("HOLD", x + CARD_DRAW_WIDTH / 2, PLAYER_Y + CARD_DRAW_HEIGHT + 5, COLORS.gold, 2, "center");
    }
  }

  // Status strip.
  canvas.fillRect(70, STATUS_TOP + 2, W - 140, 2, COLORS.gold);
  let line1 = "";
  let line2 = "";
  let line2Color: RGB = COLORS.muted;
  if (session.phase === "bet") {
    [line1, line2] = betNoticeLines(session.notice);
  } else if (session.phase === "draw") {
    line1 = `BET ${session.stake} DROPS`;
    line2 = "HOLD CARDS, THEN DRAW";
  } else {
    line1 = `BET ${session.stake} DROPS`;
    if (session.notice === "payout_error") {
      line1 = "PAYOUT ERROR";
      line2 = "PLEASE TRY AGAIN LATER";
    } else if (session.result === "win") {
      const profit = (session.payout ?? 0) - session.stake;
      line2 = `YOU WIN +${profit}`;
      line2Color = COLORS.gold;
    } else if (session.result === "push") {
      line2 = "TIE - STAKE RETURNED";
    } else {
      line2 = `YOU LOSE ${session.stake}`;
    }
  }
  canvas.drawText(line1, W / 2, H - 84, COLORS.cream, 2, "center");
  if (line2) {
    canvas.drawText(line2, W / 2, H - 56, line2Color, 2, "center");
  }

  return canvas.toPng();
}
