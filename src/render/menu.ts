import { Canvas, type RGB } from "./canvas";
import { drawPlayingCard } from "./cards";

export const MENU_BANNER_WIDTH = 820;
export const MENU_BANNER_HEIGHT = 470;

const COLORS = {
  feltTop: [12, 66, 49] as RGB,
  feltBottom: [5, 34, 26] as RGB,
  feltLine: [24, 102, 76] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
  dark: [3, 28, 21] as RGB,
  tile: [15, 80, 59] as RGB,
  safe: [30, 128, 94] as RGB,
  mine: [148, 40, 38] as RGB,
  white: [250, 249, 245] as RGB,
  border: [205, 202, 192] as RGB,
  pip: [25, 28, 32] as RGB,
};

const PIP_PATTERNS: Record<number, Array<[number, number]>> = {
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
  6: [[0, 0], [0, 1], [0, 2], [2, 0], [2, 1], [2, 2]],
};

function mix(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function drawDie(canvas: Canvas, x: number, y: number, size: number, value: number): void {
  const radius = Math.round(size * 0.18);
  canvas.fillRoundedRect(x + 5, y + 7, size, size, radius, COLORS.dark);
  canvas.fillRoundedRect(x, y, size, size, radius, COLORS.border);
  canvas.fillRoundedRect(x + 3, y + 3, size - 6, size - 6, radius - 2, COLORS.white);
  const min = size * 0.28;
  const mid = size * 0.5;
  const max = size * 0.72;
  const coords = [min, mid, max];
  const pipRadius = size * 0.075;
  for (const [col, row] of PIP_PATTERNS[value] ?? PIP_PATTERNS[5]) {
    canvas.fillCircle(x + coords[col], y + coords[row], pipRadius, COLORS.pip);
  }
}

function drawMinesGrid(canvas: Canvas, x: number, y: number): void {
  const tile = 46;
  const gap = 6;
  const opened = new Map<number, number>([
    [6, 1],
    [7, 2],
    [11, 3],
    [12, 4],
    [17, 5],
  ]);
  const mines = new Set([2, 4, 8, 10, 14, 16, 20, 22, 24]);
  for (let index = 0; index < 25; index++) {
    const col = index % 5;
    const row = Math.floor(index / 5);
    const tx = x + col * (tile + gap);
    const ty = y + row * (tile + gap);
    canvas.fillRoundedRect(tx + 2, ty + 3, tile, tile, 9, COLORS.dark);
    if (opened.has(index)) {
      canvas.fillRoundedRect(tx, ty, tile, tile, 9, COLORS.safe);
      canvas.strokeRoundedRect(tx, ty, tile, tile, 9, COLORS.gold, 2);
      canvas.drawText(String(opened.get(index)), tx + tile / 2, ty + tile / 2 - 6, COLORS.cream, 2, "center");
    } else if (mines.has(index)) {
      canvas.fillRoundedRect(tx, ty, tile, tile, 9, COLORS.mine);
      canvas.strokeRoundedRect(tx, ty, tile, tile, 9, COLORS.gold, 2);
      canvas.drawText("X", tx + tile / 2, ty + tile / 2 - 6, COLORS.cream, 2, "center");
    } else {
      canvas.fillRoundedRect(tx, ty, tile, tile, 9, COLORS.feltLine);
      canvas.fillRoundedRect(tx + 2, ty + 2, tile - 4, tile - 4, 7, COLORS.tile);
      canvas.fillCircle(tx + tile / 2, ty + tile / 2, 3, COLORS.muted);
    }
  }
}

/** Builds the /start menu banner: cards, dice and a small mines board. */
export function renderMenuBanner(): Buffer {
  const canvas = new Canvas(MENU_BANNER_WIDTH, MENU_BANNER_HEIGHT);

  // Vertical felt gradient.
  for (let y = 0; y < MENU_BANNER_HEIGHT; y++) {
    const t = y / (MENU_BANNER_HEIGHT - 1);
    canvas.fillRect(0, y, MENU_BANNER_WIDTH, 1, mix(COLORS.feltTop, COLORS.feltBottom, t));
  }
  // Soft central glow.
  canvas.fillCircle(MENU_BANNER_WIDTH / 2, 220, 290, [26, 110, 82], 26);
  canvas.fillCircle(MENU_BANNER_WIDTH / 2, 220, 190, [26, 110, 82], 22);

  // Frames.
  canvas.strokeRect(18, 16, MENU_BANNER_WIDTH - 36, MENU_BANNER_HEIGHT - 32, COLORS.feltLine, 1);
  canvas.strokeRect(24, 22, MENU_BANNER_WIDTH - 48, MENU_BANNER_HEIGHT - 44, COLORS.feltLine, 1);

  // Title.
  canvas.drawText("GOMO6 GAMES", MENU_BANNER_WIDTH / 2, 40, COLORS.gold, 5, "center");
  canvas.fillRoundedRect(MENU_BANNER_WIDTH / 2 - 95, 88, 190, 3, 1, COLORS.gold);
  canvas.drawText("PLAY FOR DROPS", MENU_BANNER_WIDTH / 2, 102, COLORS.muted, 2, "center");

  // Fanned cards on the left.
  drawPlayingCard(canvas, { rank: 13, suit: 1 }, 138, 152, { scale: 1.5 });
  drawPlayingCard(canvas, { rank: 1, suit: 0 }, 66, 178, { scale: 1.5 });

  // Dice in the center.
  drawDie(canvas, 304, 198, 112, 5);
  drawDie(canvas, 380, 246, 112, 6);

  // Mini mines board on the right.
  drawMinesGrid(canvas, 548, 156);

  // Small gold sparkles.
  const sparkles: Array<[number, number, number]> = [
    [286, 138, 4],
    [538, 130, 5],
    [520, 410, 3],
    [292, 402, 3],
    [770, 138, 3],
    [48, 398, 3],
  ];
  for (const [x, y, r] of sparkles) canvas.fillCircle(x, y, r, COLORS.gold, 170);

  return canvas.toPng();
}
