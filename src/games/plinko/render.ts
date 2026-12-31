import { Canvas, type RGB } from "../../render/canvas";
import {
  PLINKO_BUCKETS,
  PLINKO_ROWS,
  plinkoMultiplier,
  rightsAfter,
  type PlinkoRisk,
} from "./engine";
import type { PlinkoNotice, PlinkoSession } from "./types";

export const PLINKO_TABLE_WIDTH = 820;
export const PLINKO_TABLE_HEIGHT = 470;

const COLORS = {
  felt: [10, 62, 46] as RGB,
  feltDark: [6, 43, 33] as RGB,
  feltLine: [24, 102, 76] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
  dim: [96, 136, 120] as RGB,
  shadow: [3, 28, 21] as RGB,
  peg: [206, 224, 214] as RGB,
  ball: [250, 230, 150] as RGB,
  ballCore: [255, 249, 224] as RGB,
  bucketLow: [60, 38, 44] as RGB,
  bucketLowBorder: [132, 72, 76] as RGB,
  bucketMid: [17, 76, 59] as RGB,
  bucketMidBorder: [48, 128, 102] as RGB,
  bucketGood: [26, 112, 84] as RGB,
  bucketGoodBorder: [82, 170, 134] as RGB,
  bucketGold: [246, 196, 83] as RGB,
  bucketGoldBorder: [255, 232, 164] as RGB,
  darkInk: [22, 46, 36] as RGB,
  loss: [214, 86, 68] as RGB,
};

const CENTER_X = PLINKO_TABLE_WIDTH / 2;
const PITCH = 56;
const PEG_TOP_Y = 78;
const PEG_ROW_GAP = 22;
const BUCKET_Y = 344;
const BUCKET_HEIGHT = 34;
const BUCKET_WIDTH = 52;
const FINAL_BALL_Y = BUCKET_Y - 6;

interface Point {
  x: number;
  y: number;
}

function ballPoint(step: number, steps: readonly number[]): Point {
  const clamped = Math.max(0, Math.min(PLINKO_ROWS, Math.floor(step)));
  if (clamped >= PLINKO_ROWS) {
    const rights = rightsAfter(steps, PLINKO_ROWS);
    return {
      x: CENTER_X + (rights - PLINKO_ROWS / 2) * PITCH,
      y: FINAL_BALL_Y,
    };
  }
  const rights = rightsAfter(steps, clamped);
  return {
    x: CENTER_X + (rights - clamped / 2) * PITCH,
    y: PEG_TOP_Y + clamped * PEG_ROW_GAP,
  };
}

function formatBucketMultiplier(value: number): string {
  return `${Math.round(value * 100) / 100}X`;
}

function betNoticeLines(notice: PlinkoNotice | undefined): [string, string] {
  switch (notice) {
    case "payment_error":
      return ["PAYMENT ERROR", "CHOOSE STAKE BELOW"];
    case "payment_expired":
      return ["PAYMENT EXPIRED", "CHOOSE STAKE BELOW"];
    case "payment_cancelled":
      return ["PAYMENT CANCELLED", "CHOOSE STAKE BELOW"];
    default:
      return ["PLACE YOUR BET", "CHOOSE RISK AND STAKE BELOW"];
  }
}

function drawBoard(canvas: Canvas, risk: PlinkoRisk, rtp: number): void {
  // Pegs: row r has r + 1 pegs.
  for (let row = 0; row < PLINKO_ROWS; row++) {
    const y = PEG_TOP_Y + row * PEG_ROW_GAP;
    for (let peg = 0; peg <= row; peg++) {
      const x = CENTER_X + (peg - row / 2) * PITCH;
      canvas.fillCircle(x + 1, y + 1, 3.5, COLORS.shadow);
      canvas.fillCircle(x, y, 3, COLORS.peg);
    }
  }

  // Buckets with multiplier labels.
  for (let bucket = 0; bucket < PLINKO_BUCKETS; bucket++) {
    const cx = CENTER_X + (bucket - PLINKO_ROWS / 2) * PITCH;
    const x = Math.round(cx - BUCKET_WIDTH / 2);
    const mult = plinkoMultiplier(risk, bucket, rtp);
    let fill = COLORS.bucketLow;
    let border = COLORS.bucketLowBorder;
    let ink: RGB = COLORS.muted;
    if (mult >= 8) {
      fill = COLORS.bucketGold;
      border = COLORS.bucketGoldBorder;
      ink = COLORS.darkInk;
    } else if (mult >= 2) {
      fill = COLORS.bucketGood;
      border = COLORS.bucketGoodBorder;
      ink = COLORS.cream;
    } else if (mult >= 1) {
      fill = COLORS.bucketMid;
      border = COLORS.bucketMidBorder;
      ink = COLORS.cream;
    }
    canvas.fillRoundedRect(x + 2, BUCKET_Y + 3, BUCKET_WIDTH, BUCKET_HEIGHT, 8, COLORS.shadow);
    canvas.fillRoundedRect(x, BUCKET_Y, BUCKET_WIDTH, BUCKET_HEIGHT, 8, fill);
    canvas.strokeRoundedRect(x, BUCKET_Y, BUCKET_WIDTH, BUCKET_HEIGHT, 8, border, 1);
    const label = formatBucketMultiplier(mult);
    const scale = label.length <= 4 ? 2 : 1;
    canvas.drawText(
      label,
      cx,
      BUCKET_Y + Math.round((BUCKET_HEIGHT - 7 * scale) / 2),
      ink,
      scale,
      "center",
    );
  }
}

function highlightBucket(canvas: Canvas, bucket: number): void {
  const cx = CENTER_X + (bucket - PLINKO_ROWS / 2) * PITCH;
  const x = Math.round(cx - BUCKET_WIDTH / 2);
  canvas.strokeRoundedRect(x - 2, BUCKET_Y - 2, BUCKET_WIDTH + 4, BUCKET_HEIGHT + 4, 10, COLORS.gold, 3);
}

function drawTrailAndBall(
  canvas: Canvas,
  session: PlinkoSession,
  step: number,
  active: boolean,
): void {
  if (session.steps.length < PLINKO_ROWS) return;
  const limit = Math.max(0, Math.min(PLINKO_ROWS, Math.floor(step)));

  // Highlight pegs the ball has already touched.
  for (let i = 0; i < limit; i++) {
    const point = ballPoint(i, session.steps);
    canvas.fillCircle(point.x, point.y, 4, COLORS.gold, active ? 200 : 140);
  }
  // Subtle trail of the ball's earlier positions.
  for (let i = 1; i < limit; i++) {
    const point = ballPoint(i, session.steps);
    canvas.fillCircle(point.x, point.y, 3, COLORS.ball, 55);
  }

  const ball = ballPoint(limit, session.steps);
  canvas.fillCircle(ball.x + 2, ball.y + 2, 8, COLORS.shadow);
  canvas.fillCircle(ball.x, ball.y, 7, COLORS.ball);
  canvas.fillCircle(ball.x - 2, ball.y - 2, 3, COLORS.ballCore);
  if (limit >= PLINKO_ROWS && session.bucket !== undefined) {
    highlightBucket(canvas, session.bucket);
  }
}

/** Draws the Plinko board; `step` selects the animation frame (0..12). */
export function renderPlinkoTable(
  session: PlinkoSession,
  rtp = 0.98,
  step?: number,
): Buffer {
  const canvas = new Canvas(PLINKO_TABLE_WIDTH, PLINKO_TABLE_HEIGHT);
  canvas.fillRect(0, 0, PLINKO_TABLE_WIDTH, PLINKO_TABLE_HEIGHT, COLORS.felt);
  canvas.fillRect(0, PLINKO_TABLE_HEIGHT - 76, PLINKO_TABLE_WIDTH, 76, COLORS.feltDark);
  canvas.fillRect(0, PLINKO_TABLE_HEIGHT - 78, PLINKO_TABLE_WIDTH, 2, COLORS.gold);
  canvas.strokeRect(18, 14, PLINKO_TABLE_WIDTH - 36, PLINKO_TABLE_HEIGHT - 104, COLORS.feltLine, 1);
  canvas.strokeRect(24, 20, PLINKO_TABLE_WIDTH - 48, PLINKO_TABLE_HEIGHT - 116, COLORS.feltLine, 1);

  canvas.drawText("PLINKO", PLINKO_TABLE_WIDTH / 2, 18, COLORS.gold, 3, "center");

  drawBoard(canvas, session.risk, rtp);

  let line1 = "";
  let line2 = "";
  let line2Color: RGB = COLORS.muted;

  if (session.phase === "bet") {
    [line1, line2] = betNoticeLines(session.notice);
  } else if (session.phase === "dropping") {
    line1 = `BET ${session.stake} DROPS / ${session.risk.toUpperCase()} RISK`;
    line2 = "BALL DROPPING...";
    const frameStep = step ?? 0;
    drawTrailAndBall(canvas, session, frameStep, true);
  } else {
    const bucket = session.bucket ?? 0;
    const mult = session.multiplier ?? plinkoMultiplier(session.risk, bucket, rtp);
    const payout = session.payout ?? 0;
    const profit = payout - session.stake;
    if (session.notice === "payout_error") {
      line1 = "PAYOUT ERROR";
      line2 = "PLEASE TRY AGAIN LATER";
    } else {
      line1 = `${bucket + 1}/${PLINKO_BUCKETS} / X${mult} / ${session.risk.toUpperCase()}`;
      line2 = `PAYOUT ${payout} DROPS / NET ${profit >= 0 ? "+" : ""}${profit}`;
      line2Color = profit >= 0 ? COLORS.gold : COLORS.loss;
    }
    drawTrailAndBall(canvas, session, PLINKO_ROWS, false);
  }

  canvas.drawText(line1, PLINKO_TABLE_WIDTH / 2, PLINKO_TABLE_HEIGHT - 58, COLORS.cream, 2, "center");
  if (line2) {
    canvas.drawText(line2, PLINKO_TABLE_WIDTH / 2, PLINKO_TABLE_HEIGHT - 34, line2Color, 2, "center");
  }
  return canvas.toPng();
}
