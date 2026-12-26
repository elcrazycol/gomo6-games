import { Canvas, type RGB } from "../../render/canvas";
import type { DiceNotice, DiceSession } from "./types";

export const DICE_TABLE_WIDTH = 820;
export const DICE_TABLE_HEIGHT = 470;

const COLORS = {
  felt: [10, 62, 46] as RGB,
  feltDark: [6, 43, 33] as RGB,
  feltLine: [24, 102, 76] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
  white: [250, 249, 245] as RGB,
  border: [205, 202, 192] as RGB,
  pip: [25, 28, 32] as RGB,
  shadow: [3, 28, 21] as RGB,
};

const DIE_SIZE = 150;
const DIE_GAP = 40;

const PIP_PATTERNS: Record<number, Array<[number, number]>> = {
  1: [[1, 1]],
  2: [[0, 0], [2, 2]],
  3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [2, 0], [0, 2], [2, 2]],
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
  6: [[0, 0], [0, 1], [0, 2], [2, 0], [2, 1], [2, 2]],
};

function drawDie(canvas: Canvas, x: number, y: number, value: number | null): void {
  const size = DIE_SIZE;
  const radius = 26;
  if (value === null) {
    canvas.fillRoundedRect(x, y, size, size, radius, COLORS.feltLine);
    canvas.fillRoundedRect(x + 3, y + 3, size - 6, size - 6, radius - 2, COLORS.feltDark);
    canvas.drawText("?", x + size / 2, y + size / 2 - 14, COLORS.muted, 4, "center");
    return;
  }
  canvas.fillRoundedRect(x + 6, y + 8, size, size, radius, COLORS.shadow);
  canvas.fillRoundedRect(x, y, size, size, radius, COLORS.border);
  canvas.fillRoundedRect(x + 3, y + 3, size - 6, size - 6, radius - 2, COLORS.white);
  const pipRadius = 13;
  const min = size * 0.28;
  const max = size * 0.72;
  const mid = size * 0.5;
  const coords = [min, mid, max];
  for (const [col, row] of PIP_PATTERNS[value] ?? PIP_PATTERNS[1]) {
    canvas.fillCircle(x + coords[col], y + coords[row], pipRadius, COLORS.pip);
  }
}

function betNoticeLines(notice: DiceNotice | undefined): [string, string] {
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

/** Draws the dice table: two big dice, sum and a status strip. */
export function renderDiceTable(session: DiceSession): Buffer {
  const canvas = new Canvas(DICE_TABLE_WIDTH, DICE_TABLE_HEIGHT);
  canvas.fillRect(0, 0, DICE_TABLE_WIDTH, DICE_TABLE_HEIGHT, COLORS.felt);
  canvas.fillRect(0, DICE_TABLE_HEIGHT - 76, DICE_TABLE_WIDTH, 76, COLORS.feltDark);
  canvas.fillRect(0, DICE_TABLE_HEIGHT - 78, DICE_TABLE_WIDTH, 2, COLORS.gold);
  canvas.strokeRect(18, 16, DICE_TABLE_WIDTH - 36, DICE_TABLE_HEIGHT - 104, COLORS.feltLine, 1);
  canvas.strokeRect(24, 22, DICE_TABLE_WIDTH - 48, DICE_TABLE_HEIGHT - 116, COLORS.feltLine, 1);

  canvas.drawText(
    session.dice ? "ROLLED" : "TWO DICE",
    DICE_TABLE_WIDTH / 2,
    36,
    COLORS.muted,
    2,
    "center",
  );
  const totalWidth = DIE_SIZE * 2 + DIE_GAP;
  const firstX = Math.round((DICE_TABLE_WIDTH - totalWidth) / 2);
  const diceY = 78;
  drawDie(canvas, firstX, diceY, session.dice?.[0] ?? null);
  drawDie(canvas, firstX + DIE_SIZE + DIE_GAP, diceY, session.dice?.[1] ?? null);

  if (session.dice && session.sum !== undefined) {
    canvas.drawText(`SUM ${session.sum}`, DICE_TABLE_WIDTH / 2, 262, COLORS.gold, 3, "center");
  }

  let line1 = "";
  let line2 = "";
  let line2Color: RGB = COLORS.muted;
  if (session.phase === "bet") {
    [line1, line2] = betNoticeLines(session.notice);
  } else if (session.phase === "player") {
    line1 = `BET ${session.stake} DROPS`;
    line2 = "PICK LESS 7 / 7 / MORE 7";
  } else if (session.phase === "done") {
    line1 = `BET ${session.stake} DROPS`;
    if (session.notice === "payout_error") {
      line1 = "PAYOUT ERROR";
      line2 = "PLEASE TRY AGAIN LATER";
    } else if (session.result === "win") {
      const profit = (session.payout ?? 0) - session.stake;
      line2 = `YOU WIN +${profit}`;
      line2Color = COLORS.gold;
    } else {
      line2 = `YOU LOSE ${session.stake}`;
    }
  }

  canvas.drawText(line1, DICE_TABLE_WIDTH / 2, DICE_TABLE_HEIGHT - 58, COLORS.cream, 2, "center");
  if (line2) {
    canvas.drawText(line2, DICE_TABLE_WIDTH / 2, DICE_TABLE_HEIGHT - 34, line2Color, 2, "center");
  }
  return canvas.toPng();
}
