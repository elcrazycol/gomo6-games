import { Canvas, type RGB } from "./canvas";

export interface CardShape {
  rank: number; // 1 = Ace, 11 = J, 12 = Q, 13 = K
  suit: number; // 0 spade, 1 heart, 2 diamond, 3 club
}

export const CARD_WIDTH = 92;
export const CARD_HEIGHT = 132;

export const RANK_LABELS: Record<number, string> = {
  1: "A",
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
};

const CARD_COLORS = {
  red: [216, 52, 60] as RGB,
  black: [25, 28, 32] as RGB,
  white: [250, 249, 245] as RGB,
  border: [205, 202, 192] as RGB,
  shadow: [3, 28, 21] as RGB,
  back: [39, 69, 128] as RGB,
  backLight: [63, 99, 170] as RGB,
};

function drawSuit(canvas: Canvas, suit: number, cx: number, cy: number, size: number, color: RGB): void {
  const s = size;
  if (suit === 1) {
    // Hearts
    canvas.fillCircle(cx - s * 0.24, cy - s * 0.16, s * 0.3, color);
    canvas.fillCircle(cx + s * 0.24, cy - s * 0.16, s * 0.3, color);
    canvas.fillPolygon(
      [
        [cx - s * 0.5, cy - s * 0.04],
        [cx + s * 0.5, cy - s * 0.04],
        [cx, cy + s * 0.55],
      ],
      color,
    );
  } else if (suit === 2) {
    // Diamonds
    canvas.fillPolygon(
      [
        [cx, cy - s * 0.55],
        [cx + s * 0.42, cy],
        [cx, cy + s * 0.55],
        [cx - s * 0.42, cy],
      ],
      color,
    );
  } else if (suit === 3) {
    // Clubs
    canvas.fillCircle(cx, cy - s * 0.3, s * 0.28, color);
    canvas.fillCircle(cx - s * 0.32, cy + s * 0.08, s * 0.28, color);
    canvas.fillCircle(cx + s * 0.32, cy + s * 0.08, s * 0.28, color);
    canvas.fillRect(cx - s * 0.1, cy + s * 0.1, s * 0.2, s * 0.45, color);
  } else {
    // Spades
    canvas.fillCircle(cx - s * 0.24, cy + s * 0.16, s * 0.3, color);
    canvas.fillCircle(cx + s * 0.24, cy + s * 0.16, s * 0.3, color);
    canvas.fillPolygon(
      [
        [cx - s * 0.5, cy + s * 0.04],
        [cx + s * 0.5, cy + s * 0.04],
        [cx, cy - s * 0.55],
      ],
      color,
    );
    canvas.fillRect(cx - s * 0.1, cy + s * 0.1, s * 0.2, s * 0.45, color);
  }
}

export interface DrawCardOptions {
  faceDown?: boolean;
  scale?: number;
}

export function drawPlayingCard(
  canvas: Canvas,
  card: CardShape,
  x: number,
  y: number,
  options: DrawCardOptions | boolean = {},
): void {
  const opts: DrawCardOptions = typeof options === "boolean" ? { faceDown: options } : options;
  const faceDown = Boolean(opts.faceDown);
  const scale = opts.scale ?? 1;
  const width = CARD_WIDTH * scale;
  const height = CARD_HEIGHT * scale;
  const radius = 10 * scale;
  const border = Math.max(1, Math.round(2 * scale));

  canvas.fillRoundedRect(x + 4 * scale, y + 6 * scale, width, height, radius, CARD_COLORS.shadow);
  if (faceDown) {
    canvas.fillRoundedRect(x, y, width, height, radius, CARD_COLORS.back);
    canvas.strokeRect(x + border, y + border, width - border * 2, height - border * 2, CARD_COLORS.backLight, border);
    const cx = x + width / 2;
    const cy = y + height / 2;
    for (let k = 0; k < 4; k++) {
      const r = (26 - k * 4) * scale;
      canvas.fillPolygon(
        [
          [cx, cy - r],
          [cx + r * 0.7, cy],
          [cx, cy + r],
          [cx - r * 0.7, cy],
        ],
        CARD_COLORS.backLight,
      );
    }
    return;
  }

  const ink = card.suit === 1 || card.suit === 2 ? CARD_COLORS.red : CARD_COLORS.black;
  canvas.fillRoundedRect(x, y, width, height, radius, CARD_COLORS.white);
  canvas.strokeRect(x + border, y + border, width - border * 2, height - border * 2, CARD_COLORS.border, border);
  const label = RANK_LABELS[card.rank] ?? "?";
  const fontScale = Math.max(1, Math.round(2 * scale));
  canvas.drawText(label, x + 9 * scale, y + 9 * scale, ink, fontScale);
  drawSuit(canvas, card.suit, x + 16 * scale, y + 42 * scale, 14 * scale, ink);
  drawSuit(canvas, card.suit, x + width / 2, y + height / 2 + 8 * scale, 42 * scale, ink);
  const labelWidth = canvas.textWidth(label, fontScale);
  canvas.drawText(
    label,
    x + width - 9 * scale - labelWidth,
    y + height - 9 * scale - 7 * fontScale,
    ink,
    fontScale,
  );
}
