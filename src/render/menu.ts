import { Canvas, type RGB } from "./canvas";

export const MENU_BANNER_WIDTH = 820;
export const MENU_BANNER_HEIGHT = 360;

const COLORS = {
  feltTop: [12, 66, 49] as RGB,
  feltBottom: [5, 34, 26] as RGB,
  feltLine: [24, 102, 76] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
  dark: [3, 28, 21] as RGB,
  white: [250, 249, 245] as RGB,
  red: [200, 44, 52] as RGB,
  black: [25, 28, 32] as RGB,
  border: [205, 202, 192] as RGB,
};

const CARD_WIDTH = 100;
const CARD_HEIGHT = 144;
const CARD_GAP = 8;
const SPACE_GAP = 28;
const CARD_LETTERS = ["G", "6", "G", "A", "M", "E", "S"];
const CARD_ARC = [10, 4, 0, 0, 0, 4, 10];

function mix(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function drawLetterCard(
  canvas: Canvas,
  letter: string,
  x: number,
  y: number,
  ink: RGB,
): void {
  const radius = 14;
  canvas.fillRoundedRect(x + 5, y + 7, CARD_WIDTH, CARD_HEIGHT, radius, COLORS.dark);
  canvas.fillRoundedRect(x, y, CARD_WIDTH, CARD_HEIGHT, radius, COLORS.gold);
  canvas.fillRoundedRect(x + 3, y + 3, CARD_WIDTH - 6, CARD_HEIGHT - 6, radius - 2, COLORS.white);
  canvas.strokeRoundedRect(
    x + 8,
    y + 8,
    CARD_WIDTH - 16,
    CARD_HEIGHT - 16,
    radius - 5,
    COLORS.border,
    1,
  );
  // Corner indices.
  canvas.drawText(letter, x + 12, y + 11, ink, 1);
  canvas.drawText(letter, x + CARD_WIDTH - 12, y + CARD_HEIGHT - 18, ink, 1, "right");
  // Big letter instead of a suit.
  canvas.drawText(letter, x + CARD_WIDTH / 2, y + 51, ink, 6, "center");
}

/** /start banner: @g6_games_bot on top and cards spelling G6 GAMES. */
export function renderMenuBanner(): Buffer {
  const canvas = new Canvas(MENU_BANNER_WIDTH, MENU_BANNER_HEIGHT);

  for (let y = 0; y < MENU_BANNER_HEIGHT; y++) {
    const t = y / (MENU_BANNER_HEIGHT - 1);
    canvas.fillRect(0, y, MENU_BANNER_WIDTH, 1, mix(COLORS.feltTop, COLORS.feltBottom, t));
  }
  canvas.fillCircle(MENU_BANNER_WIDTH / 2, 200, 280, [26, 110, 82], 26);
  canvas.fillCircle(MENU_BANNER_WIDTH / 2, 200, 180, [26, 110, 82], 20);

  canvas.strokeRect(18, 16, MENU_BANNER_WIDTH - 36, MENU_BANNER_HEIGHT - 32, COLORS.feltLine, 1);
  canvas.strokeRect(24, 22, MENU_BANNER_WIDTH - 48, MENU_BANNER_HEIGHT - 44, COLORS.feltLine, 1);

  // Bot handle.
  canvas.drawText(
    "@g6_games_bot",
    MENU_BANNER_WIDTH / 2,
    34,
    COLORS.gold,
    3,
    "center",
    255,
    true,
  );
  canvas.fillRoundedRect(MENU_BANNER_WIDTH / 2 - 78, 64, 156, 3, 1, COLORS.gold);

  // Cards spelling G6 GAMES (with a wider gap for the space).
  const totalWidth =
    CARD_LETTERS.length * CARD_WIDTH +
    (CARD_LETTERS.length - 2) * CARD_GAP +
    SPACE_GAP;
  let x = Math.round((MENU_BANNER_WIDTH - totalWidth) / 2);
  const baseY = 126;
  for (let i = 0; i < CARD_LETTERS.length; i++) {
    const ink = i % 2 === 0 ? COLORS.black : COLORS.red;
    drawLetterCard(canvas, CARD_LETTERS[i], x, baseY + CARD_ARC[i], ink);
    x += CARD_WIDTH;
    if (i < CARD_LETTERS.length - 1) {
      x += i === 1 ? SPACE_GAP : CARD_GAP;
    }
  }

  const sparkles: Array<[number, number, number]> = [
    [58, 112, 3],
    [762, 112, 3],
    [92, 306, 3],
    [728, 306, 3],
    [410, 312, 3],
  ];
  for (const [sx, sy, r] of sparkles) canvas.fillCircle(sx, sy, r, COLORS.gold, 170);

  return canvas.toPng();
}
