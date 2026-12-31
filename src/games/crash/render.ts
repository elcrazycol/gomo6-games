import { Canvas, type RGB } from "../../render/canvas";
import { crashPayout } from "./engine";
import type { CrashNotice, CrashSession } from "./types";

export const CRASH_TABLE_WIDTH = 820;
export const CRASH_TABLE_HEIGHT = 470;

const COLORS = {
  skyTop: [10, 24, 48] as RGB,
  skyBottom: [4, 10, 24] as RGB,
  feltDark: [6, 43, 33] as RGB,
  feltLine: [24, 102, 76] as RGB,
  grid: [34, 62, 92] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
  dim: [96, 136, 120] as RGB,
  loss: [214, 86, 68] as RGB,
  flame: [255, 150, 52] as RGB,
  flameCore: [255, 232, 150] as RGB,
  rocket: [232, 236, 245] as RGB,
  rocketShade: [148, 162, 186] as RGB,
  window: [88, 196, 220] as RGB,
  star: [212, 228, 245] as RGB,
  shadow: [3, 28, 21] as RGB,
};

const TITLE_Y = 16;
const FIELD_LEFT = 72;
const FIELD_RIGHT = 748;
const FIELD_TOP = 128;
const FIELD_BOTTOM = 372;

function mix(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function formatMultiplier(value: number): string {
  const safe = Number.isFinite(value) && value > 0 ? value : 1;
  return `X${safe.toFixed(2)}`;
}

function drawLine(
  canvas: Canvas,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: RGB,
  width = 1,
  alpha = 255,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
  for (let i = 0; i <= steps; i++) {
    const x = x0 + (dx * i) / steps;
    const y = y0 + (dy * i) / steps;
    if (width <= 1) canvas.set(x, y, color, alpha);
    else canvas.fillCircle(x, y, width / 2, color, alpha);
  }
}

function curvePoint(progress: number): { x: number; y: number } {
  const p = Math.max(0, Math.min(1, progress));
  return {
    x: FIELD_LEFT + p * (FIELD_RIGHT - FIELD_LEFT),
    y: FIELD_BOTTOM - p * (FIELD_BOTTOM - FIELD_TOP) * 0.86,
  };
}

function progressForMultiplier(multiplier: number): number {
  const safe = Math.max(1, multiplier);
  return Math.max(0, Math.min(1, Math.log(safe) / Math.log(20)));
}

function rotatePoint(x: number, y: number, angle: number): [number, number] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [x * cos - y * sin, x * sin + y * cos];
}

function drawRocket(canvas: Canvas, cx: number, cy: number, crashed: boolean): void {
  const angle = -Math.PI / 5;
  const transform = (x: number, y: number): [number, number] => {
    const [rx, ry] = rotatePoint(x, y, angle);
    return [cx + rx, cy + ry];
  };
  if (crashed) {
    // Explosion burst at the crash point.
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI * 2 * i) / 12;
      const len = i % 2 === 0 ? 26 : 16;
      const [x1, y1] = transform(Math.cos(a) * 8, Math.sin(a) * 8);
      const [x2, y2] = transform(Math.cos(a) * len, Math.sin(a) * len);
      drawLine(canvas, x1, y1, x2, y2, COLORS.flame, 4);
    }
    canvas.fillCircle(cx, cy, 17, COLORS.loss);
    canvas.fillCircle(cx, cy, 10, COLORS.flame);
    canvas.fillCircle(cx, cy, 5, COLORS.flameCore);
    return;
  }
  // Flame behind the rocket.
  const flame = [transform(-16, 0), transform(-32, -6), transform(-24, 0), transform(-32, 6)];
  canvas.fillPolygon(flame, COLORS.flame);
  const core = [transform(-16, 0), transform(-25, -3), transform(-20, 0), transform(-25, 3)];
  canvas.fillPolygon(core, COLORS.flameCore);
  // Fins.
  const finTop = [transform(-8, -7), transform(-17, -17), transform(-11, -5)];
  const finBottom = [transform(-8, 7), transform(-17, 17), transform(-11, 5)];
  canvas.fillPolygon(finTop, COLORS.loss);
  canvas.fillPolygon(finBottom, COLORS.loss);
  // Body.
  const body = [
    transform(22, 0),
    transform(10, -7),
    transform(-10, -8),
    transform(-15, 0),
    transform(-10, 8),
    transform(10, 7),
  ];
  canvas.fillPolygon(body, COLORS.rocket);
  const shade = [transform(-4, -7), transform(-14, 0), transform(-4, 7)];
  canvas.fillPolygon(shade, COLORS.rocketShade);
  // Window.
  const [wx, wy] = transform(5, 0);
  canvas.fillCircle(wx, wy, 3.5, COLORS.window);
}

function drawField(canvas: Canvas, session: CrashSession): void {
  // Grid.
  for (let x = FIELD_LEFT; x <= FIELD_RIGHT; x += 64) {
    canvas.fillRect(x, FIELD_TOP, 1, FIELD_BOTTOM - FIELD_TOP, COLORS.grid, 90);
  }
  for (let y = FIELD_TOP; y <= FIELD_BOTTOM; y += 48) {
    canvas.fillRect(FIELD_LEFT, y, FIELD_RIGHT - FIELD_LEFT, 1, COLORS.grid, 90);
  }
  // Deterministic stars.
  for (let i = 0; i < 46; i++) {
    const x = 32 + ((i * 137) % (CRASH_TABLE_WIDTH - 64));
    const y = 48 + ((i * 89) % (FIELD_BOTTOM - 8));
    const r = i % 5 === 0 ? 2 : 1;
    canvas.fillCircle(x, y, r, COLORS.star, i % 3 === 0 ? 150 : 90);
  }

  const active = session.phase !== "bet";
  const multiplier = Math.max(1, session.multiplier ?? 1);
  const progress = active ? progressForMultiplier(multiplier) : 0;
  const point = curvePoint(progress);

  if (active) {
    // Trail curve from the launch point to the rocket.
    const steps = Math.max(2, Math.ceil(progress * 48));
    let prev = curvePoint(0);
    for (let i = 1; i <= steps; i++) {
      const next = curvePoint((progress * i) / steps);
      const crashed = session.phase === "done" && session.result === "crash" && i === steps;
      drawLine(
        canvas,
        prev.x,
        prev.y,
        next.x,
        next.y,
        crashed ? COLORS.loss : COLORS.gold,
        2,
        220,
      );
      prev = next;
    }
    for (let i = 0; i <= steps; i += 4) {
      const trail = curvePoint((progress * i) / steps);
      canvas.fillCircle(trail.x, trail.y, 2, COLORS.flame, 130);
    }
  }

  const crashed = session.phase === "done" && session.result === "crash";
  const rocketPos =
    session.phase === "bet"
      ? curvePoint(0)
      : crashed
        ? curvePoint(progressForMultiplier(session.crashPoint ?? multiplier))
        : point;
  if (session.phase !== "bet") {
    drawRocket(canvas, rocketPos.x, rocketPos.y, crashed);
  } else {
    drawRocket(canvas, curvePoint(0).x, curvePoint(0).y, false);
  }
}

function betNoticeLines(notice: CrashNotice | undefined): [string, string] {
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

/** Draws the Crash table: rocket trajectory, live multiplier and status. */
export function renderCrashTable(session: CrashSession, rtp = 0.98): Buffer {
  const canvas = new Canvas(CRASH_TABLE_WIDTH, CRASH_TABLE_HEIGHT);
  for (let y = 0; y < CRASH_TABLE_HEIGHT; y++) {
    const t = y / (CRASH_TABLE_HEIGHT - 1);
    canvas.fillRect(0, y, CRASH_TABLE_WIDTH, 1, mix(COLORS.skyTop, COLORS.skyBottom, t));
  }
  canvas.fillRect(0, CRASH_TABLE_HEIGHT - 76, CRASH_TABLE_WIDTH, 76, COLORS.feltDark);
  canvas.fillRect(0, CRASH_TABLE_HEIGHT - 78, CRASH_TABLE_WIDTH, 2, COLORS.gold);
  canvas.strokeRect(18, 14, CRASH_TABLE_WIDTH - 36, CRASH_TABLE_HEIGHT - 104, COLORS.feltLine, 1);
  canvas.strokeRect(24, 20, CRASH_TABLE_WIDTH - 48, CRASH_TABLE_HEIGHT - 116, COLORS.feltLine, 1);

  canvas.drawText("CRASH", CRASH_TABLE_WIDTH / 2, TITLE_Y, COLORS.gold, 3, "center");
  drawField(canvas, session);

  const multiplier = Math.max(1, session.multiplier ?? 1);
  let bigText = formatMultiplier(multiplier);
  let bigColor: RGB = COLORS.gold;
  let bigLabel = "";
  if (session.phase === "bet") {
    bigText = "READY";
    bigColor = COLORS.muted;
    bigLabel = "ROCKET";
  } else if (session.phase === "flying") {
    bigColor = COLORS.gold;
    bigLabel = "MULTIPLIER";
  } else if (session.result === "crash") {
    bigText = formatMultiplier(session.crashPoint ?? multiplier);
    bigColor = COLORS.loss;
    bigLabel = "CRASHED";
  } else {
    bigText = formatMultiplier(session.cashedOutMultiplier ?? multiplier);
    bigColor = COLORS.gold;
    bigLabel = "CASHED OUT";
  }
  canvas.drawText(bigLabel, CRASH_TABLE_WIDTH / 2, 58, COLORS.muted, 2, "center");
  const scale = bigText.length > 6 ? 4 : 5;
  canvas.drawText(
    bigText,
    CRASH_TABLE_WIDTH / 2,
    78,
    bigColor,
    scale,
    "center",
  );

  let line1 = "";
  let line2 = "";
  let line2Color: RGB = COLORS.muted;
  if (session.phase === "bet") {
    [line1, line2] = betNoticeLines(session.notice);
  } else if (session.phase === "flying") {
    line1 = `BET ${session.stake} DROPS / MULT ${formatMultiplier(multiplier)}`;
    const payout = crashPayout(session.stake, multiplier);
    line2 = `CASH OUT ${payout} DROPS NOW`;
    line2Color = COLORS.gold;
  } else if (session.notice === "payout_error") {
    line1 = "PAYOUT ERROR";
    line2 = "PLEASE TRY AGAIN LATER";
  } else if (session.result === "crash") {
    line1 = `CRASHED AT ${formatMultiplier(session.crashPoint ?? multiplier)}`;
    line2 = `YOU LOSE ${session.stake}`;
    line2Color = COLORS.loss;
  } else {
    const payout = session.payout ?? 0;
    const profit = payout - session.stake;
    line1 = `CASHED OUT AT ${formatMultiplier(session.cashedOutMultiplier ?? multiplier)}`;
    line2 = `YOU WIN +${profit}`;
    line2Color = COLORS.gold;
  }
  void rtp;

  canvas.drawText(line1, CRASH_TABLE_WIDTH / 2, CRASH_TABLE_HEIGHT - 58, COLORS.cream, 2, "center");
  if (line2) {
    canvas.drawText(line2, CRASH_TABLE_WIDTH / 2, CRASH_TABLE_HEIGHT - 34, line2Color, 2, "center");
  }
  return canvas.toPng();
}
