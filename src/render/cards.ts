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

export function drawPlayingCard(
  canvas: Canvas,
  card: CardShape,
  x: number,
  y: number,
  faceDown = false,
): void {
  canvas.fillRoundedRect(x + 4, y + 6, CARD_WIDTH, CARD_HEIGHT, 10, CARD_COLORS.shadow);
  if (faceDown) {
    canvas.fillRoundedRect(x, y, CARD_WIDTH, CARD_HEIGHT, 10, CARD_COLORS.back);
    canvas.strokeRect(x + 2, y + 2, CARD_WIDTH - 4, CARD_HEIGHT - 4, CARD_COLORS.backLight, 2);
    const cx = x + CARD_WIDTH / 2;
    const cy = y + CARD_HEIGHT / 2;
    for (let k = 0; k < 4; k++) {
      const r = 26 - k * 4;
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
  canvas.fillRoundedRect(x, y, CARD_WIDTH, CARD_HEIGHT, 10, CARD_COLORS.white);
  canvas.strokeRect(x + 1, y + 1, CARD_WIDTH - 2, CARD_HEIGHT - 2, CARD_COLORS.border, 2);
  const label = RANK_LABELS[card.rank] ?? "?";
  canvas.drawText(label, x + 9, y + 9, ink, 2);
  drawSuit(canvas, card.suit, x + 16, y + 42, 14, ink);
  drawSuit(canvas, card.suit, x + CARD_WIDTH / 2, y + CARD_HEIGHT / 2 + 8, 42, ink);
  const labelWidth = canvas.textWidth(label, 2);
  canvas.drawText(label, x + CARD_WIDTH - 9 - labelWidth, y + CARD_HEIGHT - 9 - 7 * 2, ink, 2);
}
