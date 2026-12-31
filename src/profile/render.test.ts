import { describe, expect, it } from "vitest";
import type { UserProfileSnapshot } from "../core/ledger";
import { Canvas } from "../render/canvas";
import { decodeImage } from "./avatar";
import { PROFILE_CARD_HEIGHT, PROFILE_CARD_WIDTH, renderProfileCard } from "./render";

function emptyStats(overrides: Partial<UserProfileSnapshot> = {}): UserProfileSnapshot {
  return {
    userId: "user-1",
    totalGames: 0,
    totalStakeVolume: 0,
    totalPayoutVolume: 0,
    net: 0,
    rtp: null,
    avgStake: 0,
    games: [],
    ...overrides,
  };
}

function sampleStats(): UserProfileSnapshot {
  const games = [
    {
      game: "blackjack",
      label: "Блэкджек",
      bucket: { stakeCount: 12, stakeVolume: 300, payoutCount: 7, payoutVolume: 420 },
      games: 12,
      stakeVolume: 300,
      payoutVolume: 420,
      net: -120,
      rtp: 1.4,
      share: 0.4,
    },
    {
      game: "mines",
      label: "Mines",
      bucket: { stakeCount: 8, stakeVolume: 200, payoutCount: 5, payoutVolume: 240 },
      games: 8,
      stakeVolume: 200,
      payoutVolume: 240,
      net: -40,
      rtp: 1.2,
      share: 0.267,
    },
    {
      game: "limbo",
      label: "Лимбо",
      bucket: { stakeCount: 5, stakeVolume: 125, payoutCount: 2, payoutVolume: 250 },
      games: 5,
      stakeVolume: 125,
      payoutVolume: 250,
      net: -125,
      rtp: 2,
      share: 0.167,
    },
  ];
  return {
    userId: "user-1",
    totalGames: 25,
    totalStakeVolume: 625,
    totalPayoutVolume: 910,
    net: -285,
    rtp: 910 / 625,
    avgStake: 25,
    games,
  };
}

describe("profile card renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderProfileCard({
      username: "lesha",
      displayName: "Лёша",
      stats: emptyStats(),
    });
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    expect(png.readUInt32BE(16)).toBe(PROFILE_CARD_WIDTH);
    expect(png.readUInt32BE(20)).toBe(PROFILE_CARD_HEIGHT);
  });

  it("renders an empty profile with initials avatar", () => {
    const png = renderProfileCard({
      username: "new_player",
      displayName: "Новый Игрок",
      stats: emptyStats(),
    });
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
  });

  it("renders stats, wins/losses, many favorites and a real avatar image", () => {
    const avatarCanvas = new Canvas(32, 32, [200, 40, 80]);
    avatarCanvas.fillCircle(16, 16, 10, [40, 200, 120]);
    const avatar = decodeImage(avatarCanvas.toPng())!;
    const stats = sampleStats();
    // More than five games triggers the "ещё N игр" footer.
    for (let i = 0; i < 4; i++) {
      stats.games.push({
        ...stats.games[2],
        game: `extra${i}`,
        label: `Игра ${i + 1}`,
        games: 1,
        share: 0.01,
      });
    }
    const positive = renderProfileCard({
      username: "long_username_here",
      displayName: "Очень Длинное Имя Пользователя Которое Надо Обрезать",
      avatar,
      stats: { ...stats, net: 12345, rtp: 0.98 },
    });
    expect(positive.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
  });
});
