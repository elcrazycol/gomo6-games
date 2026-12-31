import { describe, expect, it } from "vitest";
import { TOWER_TABLE_HEIGHT, TOWER_TABLE_WIDTH, renderTowerTable } from "./render";
import type { TowerSession } from "./types";

const baseSession = (overrides: Partial<TowerSession> = {}): TowerSession => ({
  id: "abc12345",
  chatId: "chat",
  messageId: "msg",
  userId: "user",
  phase: "bet",
  stake: 0,
  preset: "medium",
  traps: [],
  opened: [],
  betSeq: 0,
  round: 0,
  ...overrides,
});

describe("tower renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderTowerTable(baseSession());
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.readUInt32BE(16)).toBe(TOWER_TABLE_WIDTH);
    expect(png.readUInt32BE(20)).toBe(TOWER_TABLE_HEIGHT);
  });

  it("renders every preset, phase and result without throwing", () => {
    const cases: Array<Partial<TowerSession>> = [
      { phase: "bet", preset: "easy" },
      { phase: "bet", preset: "medium", notice: "payment_error" },
      { phase: "bet", preset: "hard", notice: "payment_expired" },
      { phase: "bet", preset: "easy", notice: "payment_cancelled" },
      { phase: "player", preset: "easy", stake: 10, traps: [[1]], opened: [] },
      {
        phase: "player",
        preset: "medium",
        stake: 10,
        traps: [[1], [1]],
        opened: [0, 0],
      },
      {
        phase: "player",
        preset: "hard",
        stake: 25,
        traps: [[1, 2], [1, 2]],
        opened: [0, 0, 0, 0],
      },
      {
        phase: "done",
        preset: "medium",
        stake: 10,
        traps: [[1], [1], [1]],
        opened: [0],
        hitFloor: 1,
        hitDoor: 1,
        result: "lose",
        payout: 0,
      },
      {
        phase: "done",
        preset: "hard",
        stake: 10,
        traps: [[1, 2], [1, 2], [1, 2]],
        opened: [0, 0],
        result: "cashout",
        payout: 88,
      },
      {
        phase: "done",
        preset: "hard",
        stake: 10,
        traps: [[1, 2], [1, 2], [1, 2], [1, 2], [1, 2]],
        opened: [0, 0, 0, 0, 0],
        result: "cashout",
        payout: 2381,
      },
      {
        phase: "done",
        preset: "easy",
        stake: 10,
        traps: [[1]],
        opened: [0],
        result: "cashout",
        payout: 14,
        notice: "payout_error",
      },
    ];
    for (const overrides of cases) {
      const png = renderTowerTable(baseSession(overrides));
      expect(png.subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
    }
  });
});
