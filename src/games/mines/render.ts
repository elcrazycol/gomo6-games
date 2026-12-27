import { Canvas, type RGB } from "../../render/canvas";
import { MINES_GRID_SIZE, minesPayout } from "./engine";
import type { MinesNotice, MinesSession } from "./types";

export const MINES_TABLE_WIDTH = 820;
export const MINES_TABLE_HEIGHT = 470;

const COLORS = {
  felt: [10, 62, 46] as RGB,
  feltDark: [6, 43, 33] as RGB,
  feltLine: [24, 102, 76] as RGB,
  tile: [15, 80, 59] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
  safe: [30, 128, 94] as RGB,
  safeBorder: [246, 196, 83] as RGB,
  mine: [120, 34, 34] as RGB,
  mineBorder: [214, 86, 68] as RGB,
  hit: [198, 54, 44] as RGB,
  shadow: [3, 28, 21] as RGB,
};

const TILE = 58;
const GAP = 8;
const GRID_WIDTH = MINES_GRID_SIZE * TILE + (MINES_GRID_SIZE - 1) * GAP;
const GRID_X = Math.round((MINES_TABLE_WIDTH - GRID_WIDTH) / 2);
const GRID_Y = 56;

function drawTile(
  canvas: Canvas,
  index: number,
  session: MinesSession,
  openedOrder: Map<number, number>,
): void {
  const col = index % MINES_GRID_SIZE;
  const row = Math.floor(index / MINES_GRID_SIZE);
  const x = GRID_X + col * (TILE + GAP);
  const y = GRID_Y + row * (TILE + GAP);
  const isMine = session.mineCells.includes(index);
  const order = openedOrder.get(index);
  const mineRevealed = session.phase === "done" && session.result === "lose" && isMine;

  canvas.fillRoundedRect(x + 3, y + 4, TILE, TILE, 12, COLORS.shadow);
  if (order !== undefined) {
    canvas.fillRoundedRect(x, y, TILE, TILE, 12, COLORS.safe);
    canvas.strokeRoundedRect(x, y, TILE, TILE, 12, COLORS.safeBorder, 2);
    const label = String(order);
    canvas.drawText(
      label,
      x + TILE / 2,
      y + TILE / 2 - 7,
      COLORS.cream,
      label.length > 2 ? 1 : 2,
      "center",
    );
    return;
  }
  if (mineRevealed) {
    const isHit = session.hitCell === index;
    canvas.fillRoundedRect(x, y, TILE, TILE, 12, isHit ? COLORS.hit : COLORS.mine);
    canvas.strokeRoundedRect(
      x,
      y,
      TILE,
      TILE,
      12,
      isHit ? COLORS.gold : COLORS.mineBorder,
      isHit ? 3 : 2,
    );
    canvas.drawText("X", x + TILE / 2, y + TILE / 2 - 7, COLORS.cream, 2, "center");
    return;
  }
  canvas.fillRoundedRect(x, y, TILE, TILE, 12, COLORS.feltLine);
  canvas.fillRoundedRect(x + 3, y + 3, TILE - 6, TILE - 6, 10, COLORS.tile);
  canvas.fillCircle(x + TILE / 2, y + TILE / 2, 4, COLORS.muted);
}

function betNoticeLines(notice: MinesNotice | undefined): [string, string] {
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

/** Draws the Mines table: 5×5 grid, mine counter and a status strip. */
export function renderMinesTable(session: MinesSession, rtp = 0.98): Buffer {
  const canvas = new Canvas(MINES_TABLE_WIDTH, MINES_TABLE_HEIGHT);
  canvas.fillRect(0, 0, MINES_TABLE_WIDTH, MINES_TABLE_HEIGHT, COLORS.felt);
  canvas.fillRect(0, MINES_TABLE_HEIGHT - 76, MINES_TABLE_WIDTH, 76, COLORS.feltDark);
  canvas.fillRect(0, MINES_TABLE_HEIGHT - 78, MINES_TABLE_WIDTH, 2, COLORS.gold);
  canvas.strokeRect(18, 14, MINES_TABLE_WIDTH - 36, MINES_TABLE_HEIGHT - 104, COLORS.feltLine, 1);
  canvas.strokeRect(24, 20, MINES_TABLE_WIDTH - 48, MINES_TABLE_HEIGHT - 116, COLORS.feltLine, 1);

  canvas.drawText("MINES", MINES_TABLE_WIDTH / 2, 24, COLORS.gold, 3, "center");

  const openedOrder = new Map<number, number>();
  session.opened.forEach((cell, i) => openedOrder.set(cell, i + 1));
  for (let index = 0; index < MINES_GRID_SIZE * MINES_GRID_SIZE; index++) {
    drawTile(canvas, index, session, openedOrder);
  }

  let line1 = "";
  let line2 = "";
  let line2Color: RGB = COLORS.muted;
  if (session.phase === "bet") {
    [line1, line2] = betNoticeLines(session.notice);
  } else if (session.phase === "player") {
    line1 = `BET ${session.stake} DROPS / MINES ${session.mines}`;
    if (session.opened.length > 0) {
      const payout = minesPayout(session.stake, session.mines, session.opened.length, rtp);
      line2 = `OPENED ${session.opened.length} / CASH OUT ${payout}`;
      line2Color = COLORS.gold;
    } else {
      line2 = `MINES ${session.mines} / PICK ANY CELL`;
    }
  } else if (session.phase === "done") {
    line1 = `BET ${session.stake} DROPS / MINES ${session.mines}`;
    if (session.notice === "payout_error") {
      line1 = "PAYOUT ERROR";
      line2 = "PLEASE TRY AGAIN LATER";
    } else if (session.result === "lose") {
      line1 = "BOOM!";
      line2 = `YOU LOSE ${session.stake}`;
    } else {
      const profit = (session.payout ?? 0) - session.stake;
      line2 = `YOU WIN +${profit}`;
      line2Color = COLORS.gold;
    }
  }

  canvas.drawText(line1, MINES_TABLE_WIDTH / 2, MINES_TABLE_HEIGHT - 58, COLORS.cream, 2, "center");
  if (line2) {
    canvas.drawText(line2, MINES_TABLE_WIDTH / 2, MINES_TABLE_HEIGHT - 34, line2Color, 2, "center");
  }
  return canvas.toPng();
}
