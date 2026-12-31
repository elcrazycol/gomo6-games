import type { UserProfileGame, UserProfileSnapshot } from "../core/ledger";
import { Canvas, type RGB } from "../render/canvas";
import type { RgbaImage } from "./avatar";

export const PROFILE_CARD_WIDTH = 820;
export const PROFILE_CARD_HEIGHT = 620;

const COLORS = {
  feltTop: [12, 66, 49] as RGB,
  feltBottom: [5, 34, 26] as RGB,
  feltLine: [24, 102, 76] as RGB,
  panel: [8, 48, 37] as RGB,
  panelDark: [5, 36, 28] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
  dim: [110, 150, 132] as RGB,
  loss: [214, 86, 68] as RGB,
  win: [110, 205, 150] as RGB,
  barBg: [14, 58, 46] as RGB,
  darkInk: [22, 46, 36] as RGB,
};

const AVATAR_PALETTE: RGB[] = [
  [30, 128, 94],
  [66, 113, 188],
  [168, 82, 140],
  [196, 102, 52],
  [112, 96, 188],
  [52, 138, 152],
];

export interface ProfileCardInput {
  username: string;
  displayName: string;
  avatar?: RgbaImage | null;
  stats: UserProfileSnapshot;
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function formatInt(value: number): string {
  const abs = Math.round(Math.abs(value));
  return String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function formatSigned(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return "0";
  return `${rounded > 0 ? "+" : "-"}${formatInt(rounded)}`;
}

function gamesWord(count: number): string {
  const abs = Math.abs(count);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return "ИГРА";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "ИГРЫ";
  return "ИГР";
}

function fitText(
  canvas: Canvas,
  text: string,
  maxWidth: number,
  scale = 2,
): string {
  if (canvas.textWidth(text, scale) <= maxWidth) return text;
  const chars = [...text];
  while (chars.length > 0 && canvas.textWidth(`${chars.join("")}..`, scale) > maxWidth) {
    chars.pop();
  }
  return `${chars.join("")}..`;
}

function fittedScale(
  canvas: Canvas,
  text: string,
  maxWidth: number,
  maxScale: number,
  minScale = 2,
): number {
  for (let scale = maxScale; scale >= minScale; scale--) {
    if (canvas.textWidth(text, scale) <= maxWidth) return scale;
  }
  return minScale;
}

function hashText(text: string): number {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return hash;
}

function initialsFor(name: string, username: string): string {
  const source = name.trim() || username.trim();
  const words = source.split(/[\s_.-]+/).filter(Boolean);
  if (words.length >= 2) {
    return `${[...words[0]][0] ?? ""}${[...words[1]][0] ?? ""}`.toUpperCase();
  }
  const chars = [...source];
  return (chars.slice(0, 2).join("") || "G6").toUpperCase();
}

function drawAvatarImage(
  canvas: Canvas,
  image: RgbaImage,
  cx: number,
  cy: number,
  radius: number,
): void {
  if (image.width <= 0 || image.height <= 0) return;
  const cropSize = Math.min(image.width, image.height);
  const cropX = (image.width - cropSize) / 2;
  const cropY = (image.height - cropSize) / 2;
  const r2 = radius * radius;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > r2) continue;
      const u = (dx + radius + 0.5) / (radius * 2);
      const v = (dy + radius + 0.5) / (radius * 2);
      const sx = Math.min(
        image.width - 1,
        Math.max(0, Math.floor(cropX + u * cropSize)),
      );
      const sy = Math.min(
        image.height - 1,
        Math.max(0, Math.floor(cropY + v * cropSize)),
      );
      const i = (sy * image.width + sx) * 4;
      const alpha = image.data[i + 3] ?? 255;
      if (alpha === 0) continue;
      const color: RGB = [image.data[i], image.data[i + 1], image.data[i + 2]];
      canvas.set(cx + dx, cy + dy, color, alpha);
    }
  }
}

function drawAvatar(
  canvas: Canvas,
  cx: number,
  cy: number,
  radius: number,
  name: string,
  username: string,
  image?: RgbaImage | null,
): void {
  canvas.fillCircle(cx + 3, cy + 5, radius + 5, [3, 28, 21]);
  canvas.fillCircle(cx, cy, radius + 5, COLORS.gold);
  canvas.fillCircle(cx, cy, radius + 1, COLORS.panelDark);
  if (image) {
    drawAvatarImage(canvas, image, cx, cy, radius);
  } else {
    const color = AVATAR_PALETTE[hashText(`${name}|${username}`) % AVATAR_PALETTE.length];
    canvas.fillCircle(cx, cy, radius, color);
    canvas.fillCircle(cx - 14, cy - 14, radius * 0.55, [255, 255, 255] as RGB, 18);
    const initials = initialsFor(name, username);
    canvas.drawText(
      initials,
      cx,
      cy - 21,
      COLORS.cream,
      6,
      "center",
    );
  }
}

function drawStatCard(
  canvas: Canvas,
  x: number,
  y: number,
  width: number,
  height: number,
  label: string,
  value: string,
  valueColor: RGB,
): void {
  canvas.fillRoundedRect(x + 3, y + 4, width, height, 14, [3, 28, 21]);
  canvas.fillRoundedRect(x, y, width, height, 14, COLORS.panel);
  canvas.strokeRoundedRect(x, y, width, height, 14, COLORS.feltLine, 1);
  const labelScale = canvas.textWidth(label, 2) <= width - 18 ? 2 : 1;
  canvas.drawText(label, x + width / 2, y + 14, COLORS.muted, labelScale, "center");
  const valueScale = fittedScale(canvas, value, width - 18, 4, 2);
  canvas.drawText(
    value,
    x + width / 2,
    y + 44,
    valueColor,
    valueScale,
    "center",
  );
}

function drawFavoriteRow(
  canvas: Canvas,
  game: UserProfileGame,
  index: number,
  rowY: number,
  maxGames: number,
): void {
  const rankColor = index === 0 ? COLORS.gold : COLORS.feltLine;
  const rankInk = index === 0 ? COLORS.darkInk : COLORS.cream;
  const rankX = 60;
  const rankY = rowY + 19;
  canvas.fillCircle(rankX + 1, rankY + 2, 13, [3, 28, 21]);
  canvas.fillCircle(rankX, rankY, 12, rankColor);
  canvas.drawText(String(index + 1), rankX, rankY - 7, rankInk, 2, "center");

  const name = fitText(canvas, game.label, 390, 2);
  canvas.drawText(name, 84, rowY + 2, COLORS.cream, 2, "left");

  const barX = 84;
  const barY = rowY + 24;
  const barWidth = 410;
  const barHeight = 8;
  canvas.fillRoundedRect(barX, barY, barWidth, barHeight, 4, COLORS.barBg);
  const ratio = maxGames > 0 ? game.games / maxGames : 0;
  const fillWidth = Math.max(8, Math.round(barWidth * ratio));
  canvas.fillRoundedRect(
    barX,
    barY,
    Math.min(barWidth, fillWidth),
    barHeight,
    4,
    index === 0 ? COLORS.gold : COLORS.win,
  );

  const countText = `${game.games} ${gamesWord(game.games)}`;
  canvas.drawText(countText, 782, rowY + 2, COLORS.cream, 2, "right");
  const netColor =
    game.net > 0 ? COLORS.gold : game.net < 0 ? COLORS.loss : COLORS.muted;
  canvas.drawText(formatSigned(game.net), 782, rowY + 23, netColor, 2, "right");
}

/** Renders the `/profile` stats card with avatar, summary cards and favorites. */
export function renderProfileCard(input: ProfileCardInput): Buffer {
  const { username, displayName, avatar, stats } = input;
  const canvas = new Canvas(PROFILE_CARD_WIDTH, PROFILE_CARD_HEIGHT);

  for (let y = 0; y < PROFILE_CARD_HEIGHT; y++) {
    const t = y / (PROFILE_CARD_HEIGHT - 1);
    canvas.fillRect(0, y, PROFILE_CARD_WIDTH, 1, mix(COLORS.feltTop, COLORS.feltBottom, t));
  }
  canvas.fillCircle(PROFILE_CARD_WIDTH / 2, 190, 300, [26, 110, 82], 18);
  canvas.strokeRect(16, 12, PROFILE_CARD_WIDTH - 32, PROFILE_CARD_HEIGHT - 24, COLORS.feltLine, 1);
  canvas.strokeRect(22, 18, PROFILE_CARD_WIDTH - 44, PROFILE_CARD_HEIGHT - 36, COLORS.feltLine, 1);

  canvas.drawText("ПРОФИЛЬ", PROFILE_CARD_WIDTH / 2, 26, COLORS.gold, 3, "center");

  // Header: avatar + names.
  const safeUsername = (username || "player").replace(/^@+/, "");
  const safeDisplayName = displayName || safeUsername;
  drawAvatar(canvas, 98, 108, 46, safeDisplayName, safeUsername, avatar);
  const nameText = fitText(canvas, safeDisplayName, 590, 3);
  const nameScale = 3;
  canvas.drawText(nameText, 168, 70, COLORS.cream, nameScale, "left");
  const atUser = fitText(canvas, `@${safeUsername}`, 590, 2);
  canvas.drawText(atUser, 168, 108, COLORS.gold, 2, "left");
  canvas.drawText("GOMO6 GAMES", 168, 134, COLORS.dim, 2, "left");

  // Summary cards.
  const cardY = 176;
  const cardH = 92;
  const cardW = 174;
  const gap = 12;
  const startX = 44;
  const netColor = stats.net > 0 ? COLORS.gold : stats.net < 0 ? COLORS.loss : COLORS.muted;
  const cards: Array<{ label: string; value: string; color: RGB }> = [
    { label: "ИГР СЫГРАНО", value: formatInt(stats.totalGames), color: COLORS.cream },
    { label: "ВСЕГО СТАВОК", value: formatInt(stats.totalStakeVolume), color: COLORS.cream },
    { label: "ВЫПЛАЧЕНО", value: formatInt(stats.totalPayoutVolume), color: COLORS.cream },
    { label: "ПРОФИТ", value: formatSigned(stats.net), color: netColor },
  ];
  cards.forEach((card, index) => {
    drawStatCard(
      canvas,
      startX + index * (cardW + gap),
      cardY,
      cardW,
      cardH,
      card.label,
      card.value,
      card.color,
    );
  });

  // Favorites section.
  const sectionY = 290;
  canvas.drawText("ЛЮБИМЫЕ ИГРЫ", 44, sectionY, COLORS.gold, 2, "left");
  canvas.drawText("ИГРЫ / ПРОФИТ", 778, sectionY + 1, COLORS.dim, 1, "right");
  canvas.fillRect(44, sectionY + 22, 734, 1, COLORS.feltLine);

  const topGames = stats.games.slice(0, 5);
  if (topGames.length === 0) {
    canvas.drawText(
      "ТЫ ЕЩЁ НЕ СЫГРАЛ НИ ОДНОЙ ИГРЫ",
      PROFILE_CARD_WIDTH / 2,
      376,
      COLORS.cream,
      2,
      "center",
    );
    canvas.drawText(
      "ЗАХОДИ В /GAMES И ВЫБИРАЙ ИГРУ",
      PROFILE_CARD_WIDTH / 2,
      408,
      COLORS.muted,
      2,
      "center",
    );
  } else {
    const maxGames = topGames[0]?.games ?? 1;
    topGames.forEach((game, index) => {
      drawFavoriteRow(canvas, game, index, 320 + index * 46, maxGames);
    });
  }

  // Footer: average stake, RTP and hidden games count.
  canvas.fillRect(44, 558, 734, 1, COLORS.feltLine);
  const footerParts: string[] = [];
  if (stats.totalGames > 0) {
    footerParts.push(`СРЕДНЯЯ СТАВКА ${formatInt(Math.round(stats.avgStake))}`);
    if (stats.rtp !== null) {
      footerParts.push(`RTP ${(stats.rtp * 100).toFixed(1)}%`);
    }
    if (stats.games.length > 5) {
      footerParts.push(`ЕЩЁ ${stats.games.length - 5} ${gamesWord(stats.games.length - 5)}`);
    }
  } else {
    footerParts.push("СТАТИСТИКА ПОЯВИТСЯ ПОСЛЕ ПЕРВОЙ СТАВКИ");
  }
  const footer = fitText(canvas, footerParts.join(" / "), 730, 2);
  canvas.drawText(footer, PROFILE_CARD_WIDTH / 2, 576, COLORS.muted, 2, "center");

  return canvas.toPng();
}
