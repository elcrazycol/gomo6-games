import { Canvas, type RGB } from "../../render/canvas";
import { towerMultiplier, towerPreset, towerPayout } from "./engine";
import type { TowerNotice, TowerSession } from "./types";

export const TOWER_TABLE_WIDTH = 820;
export const TOWER_TABLE_HEIGHT = 470;

const COLORS = {
  felt: [10, 62, 46] as RGB,
  feltDark: [6, 43, 33] as RGB,
  feltLine: [24, 102, 76] as RGB,
  slab: [12, 54, 43] as RGB,
  slabActive: [17, 76, 59] as RGB,
  slabPassed: [16, 72, 55] as RGB,
  slabBorder: [30, 108, 82] as RGB,
  door: [20, 72, 56] as RGB,
  doorBorder: [56, 132, 104] as RGB,
  doorDim: [15, 58, 47] as RGB,
  doorDimBorder: [34, 88, 68] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
  dim: [96, 136, 120] as RGB,
  safe: [30, 128, 94] as RGB,
  trap: [120, 34, 34] as RGB,
  trapBorder: [214, 86, 68] as RGB,
  hit: [198, 54, 44] as RGB,
  shadow: [3, 28, 21] as RGB,
};

const TITLE_Y = 18;
const TOWER_TOP = 52;
const TOWER_BOTTOM = 384;
const MAX_FLOOR_HEIGHT = 48;
const FLOOR_GAP = 5;
const SLAB_WIDTH = 360;
const SLAB_X = Math.round((TOWER_TABLE_WIDTH - SLAB_WIDTH) / 2);

interface TowerLayout {
  floorHeight: number;
  startY: number;
}

function layoutFor(floors: number): TowerLayout {
  const gaps = Math.max(0, floors - 1) * FLOOR_GAP;
  const available = TOWER_BOTTOM - TOWER_TOP;
  const floorHeight = Math.max(
    20,
    Math.min(MAX_FLOOR_HEIGHT, Math.floor((available - gaps) / Math.max(1, floors))),
  );
  const total = floors * floorHeight + gaps;
  return { floorHeight, startY: TOWER_BOTTOM - total };
}

function formatMultiplier(value: number): string {
  return `X${value.toFixed(2)}`;
}

function formatShort(value: number): string {
  return value.toFixed(2);
}

function betNoticeLines(notice: TowerNotice | undefined): [string, string] {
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

interface DoorCell {
  x: number;
  y: number;
  w: number;
  h: number;
}

function doorCells(floorY: number, floorH: number, doors: number): DoorCell[] {
  const doorH = Math.max(12, floorH - 12);
  const doorW = doors <= 2 ? 128 : doors === 3 ? 92 : 72;
  const gap = doors <= 2 ? 16 : 12;
  const total = doors * doorW + Math.max(0, doors - 1) * gap;
  const startX = SLAB_X + Math.round((SLAB_WIDTH - total) / 2);
  const y = floorY + Math.round((floorH - doorH) / 2);
  return Array.from({ length: doors }, (_, i) => ({
    x: startX + i * (doorW + gap),
    y,
    w: doorW,
    h: doorH,
  }));
}

function drawFloor(
  canvas: Canvas,
  floorIndex: number,
  session: TowerSession,
  floorY: number,
  floorH: number,
  rtp: number,
): void {
  const preset = towerPreset(session.preset);
  const passedCount = session.opened.length;
  const isPassed = floorIndex < passedCount;
  const isActive = session.phase === "player" && floorIndex === passedCount;
  const isHitFloor = session.phase === "done" && session.hitFloor === floorIndex;
  const revealed = session.phase === "done";
  const floorTraps = session.traps[floorIndex] ?? [];

  const slabColor = isActive
    ? COLORS.slabActive
    : isPassed
      ? COLORS.slabPassed
      : COLORS.slab;
  canvas.fillRoundedRect(SLAB_X + 3, floorY + 4, SLAB_WIDTH, floorH, 10, COLORS.shadow);
  canvas.fillRoundedRect(SLAB_X, floorY, SLAB_WIDTH, floorH, 10, slabColor);
  canvas.strokeRoundedRect(
    SLAB_X,
    floorY,
    SLAB_WIDTH,
    floorH,
    10,
    isActive || isHitFloor ? COLORS.gold : COLORS.slabBorder,
    isActive || isHitFloor ? 2 : 1,
  );

  // Floor number on the left.
  canvas.drawText(
    String(floorIndex + 1),
    SLAB_X - 18,
    floorY + Math.round(floorH / 2) - 7,
    isActive || isHitFloor ? COLORS.gold : isPassed ? COLORS.cream : COLORS.dim,
    2,
    "right",
  );

  // Multiplier attainable after passing this floor, on the right.
  const mult = towerMultiplier(preset, floorIndex + 1, rtp);
  const multColor = isPassed
    ? COLORS.gold
    : isActive
      ? COLORS.cream
      : revealed && isHitFloor
        ? COLORS.trapBorder
        : COLORS.dim;
  canvas.drawText(
    formatMultiplier(mult),
    SLAB_X + SLAB_WIDTH + 18,
    floorY + Math.round(floorH / 2) - 7,
    multColor,
    2,
    "left",
  );

  const cells = doorCells(floorY, floorH, preset.doors);
  for (let door = 0; door < cells.length; door++) {
    const cell = cells[door];
    const chosen = isPassed && session.opened[floorIndex] === door;
    const isTrap = floorTraps.includes(door);
    const isHit = isHitFloor && session.hitDoor === door;
    const trapShown = revealed && isTrap && !chosen;
    const dim = !isActive && !isPassed && !isHit;

    let fill = COLORS.door;
    let border = COLORS.doorBorder;
    let borderWidth = 1;
    if (chosen) {
      fill = COLORS.safe;
      border = COLORS.gold;
      borderWidth = 2;
    } else if (isHit) {
      fill = COLORS.hit;
      border = COLORS.gold;
      borderWidth = 3;
    } else if (trapShown) {
      fill = COLORS.trap;
      border = COLORS.trapBorder;
      borderWidth = 2;
    } else if (dim) {
      fill = COLORS.doorDim;
      border = COLORS.doorDimBorder;
    } else if (isActive) {
      border = COLORS.gold;
      borderWidth = 2;
    }

    canvas.fillRoundedRect(cell.x + 2, cell.y + 3, cell.w, cell.h, 8, COLORS.shadow);
    canvas.fillRoundedRect(cell.x, cell.y, cell.w, cell.h, 8, fill);
    canvas.strokeRoundedRect(cell.x, cell.y, cell.w, cell.h, 8, border, borderWidth);

    // Door handle dot for closed doors.
    if (!chosen && !isHit && !trapShown) {
      canvas.fillCircle(cell.x + cell.w - 13, cell.y + Math.round(cell.h / 2), 3, dim ? COLORS.dim : COLORS.gold);
    }

    let label = String(door + 1);
    let color: RGB = dim ? COLORS.dim : COLORS.cream;
    if (chosen) {
      label = "OK";
      color = COLORS.cream;
    } else if (isHit || trapShown) {
      label = "X";
      color = COLORS.cream;
    }
    const scale = cell.w >= 80 ? 2 : 1;
    canvas.drawText(
      label,
      cell.x + Math.round(cell.w / 2),
      cell.y + Math.round(cell.h / 2) - Math.round((7 * scale) / 2),
      color,
      scale,
      "center",
    );
  }
}

/** Draws the Tower table: stacked floors with doors and a status strip. */
export function renderTowerTable(session: TowerSession, rtp = 0.98): Buffer {
  const canvas = new Canvas(TOWER_TABLE_WIDTH, TOWER_TABLE_HEIGHT);
  const preset = towerPreset(session.preset);
  const floors = preset.floors;
  const layout = layoutFor(floors);

  canvas.fillRect(0, 0, TOWER_TABLE_WIDTH, TOWER_TABLE_HEIGHT, COLORS.felt);
  canvas.fillRect(0, TOWER_TABLE_HEIGHT - 76, TOWER_TABLE_WIDTH, 76, COLORS.feltDark);
  canvas.fillRect(0, TOWER_TABLE_HEIGHT - 78, TOWER_TABLE_WIDTH, 2, COLORS.gold);
  canvas.strokeRect(18, 14, TOWER_TABLE_WIDTH - 36, TOWER_TABLE_HEIGHT - 104, COLORS.feltLine, 1);
  canvas.strokeRect(24, 20, TOWER_TABLE_WIDTH - 48, TOWER_TABLE_HEIGHT - 116, COLORS.feltLine, 1);

  canvas.drawText("TOWER", TOWER_TABLE_WIDTH / 2, TITLE_Y, COLORS.gold, 3, "center");

  for (let floor = 0; floor < floors; floor++) {
    const floorY =
      layout.startY + (floors - 1 - floor) * (layout.floorHeight + FLOOR_GAP);
    drawFloor(canvas, floor, session, floorY, layout.floorHeight, rtp);
  }

  let line1 = "";
  let line2 = "";
  let line2Color: RGB = COLORS.muted;
  if (session.phase === "bet") {
    [line1, line2] = betNoticeLines(session.notice);
  } else if (session.phase === "player") {
    const passed = session.opened.length;
    line1 = `BET ${session.stake} DROPS / FLOOR ${passed + 1}/${floors}`;
    if (passed > 0) {
      const mult = towerMultiplier(preset, passed, rtp);
      const payout = towerPayout(session.stake, preset, passed, rtp);
      line2 = `MULT ${formatShort(mult)} / CASH OUT ${payout}`;
      line2Color = COLORS.gold;
    } else {
      line2 = `PICK A DOOR / ${preset.key.toUpperCase()}`;
    }
  } else if (session.phase === "done") {
    if (session.notice === "payout_error") {
      line1 = "PAYOUT ERROR";
      line2 = "PLEASE TRY AGAIN LATER";
    } else if (session.result === "lose") {
      line1 = `TRAP! FLOOR ${(session.hitFloor ?? 0) + 1}`;
      line2 = `YOU LOSE ${session.stake}`;
      line2Color = COLORS.trapBorder;
    } else {
      const payout = session.payout ?? 0;
      const profit = payout - session.stake;
      if (session.opened.length >= floors) {
        line1 = "TOWER CLEARED!";
      } else {
        line1 = `CASHED OUT AT FLOOR ${session.opened.length}/${floors}`;
      }
      line2 = `YOU WIN +${profit}`;
      line2Color = COLORS.gold;
    }
  }

  canvas.drawText(line1, TOWER_TABLE_WIDTH / 2, TOWER_TABLE_HEIGHT - 58, COLORS.cream, 2, "center");
  if (line2) {
    canvas.drawText(line2, TOWER_TABLE_WIDTH / 2, TOWER_TABLE_HEIGHT - 34, line2Color, 2, "center");
  }
  return canvas.toPng();
}
