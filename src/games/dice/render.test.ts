import { describe, expect, it } from "vitest";
import { renderDiceTable, DICE_TABLE_HEIGHT, DICE_TABLE_WIDTH } from "./render";
import type { DiceSession } from "./types";

const baseSession = (overrides: Partial<DiceSession> = {}): DiceSession => ({
  id: "abc12345",
  chatId: "chat",
  messageId: "msg",
  userId: "user",
  phase: "bet",
  stake: 0,
  betSeq: 0,
  round: 0,
  ...overrides,
});

describe("dice renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderDiceTable(baseSession());
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.readUInt32BE(16)).toBe(DICE_TABLE_WIDTH);
    expect(png.readUInt32BE(20)).toBe(DICE_TABLE_HEIGHT);
  });

  it("renders bet, player and every dice face without throwing", () => {
    const cases: Array<Partial<DiceSession>> = [
      { phase: "bet", notice: "payment_expired" },
      { phase: "player", stake: 10 },
      { phase: "done", stake: 10, dice: [1, 1], sum: 2, result: "lose", payout: 0 },
      { phase: "done", stake: 10, dice: [3, 4], sum: 7, result: "win", payout: 58 },
      { phase: "done", stake: 10, dice: [6, 6], sum: 12, result: "win", payout: 23 },
      { phase: "done", stake: 10, dice: [2, 5], sum: 7, result: "win", payout: 58, notice: "payout_error" },
    ];
    for (const override of cases) {
      const png = renderDiceTable(baseSession(override));
      expect(png.length).toBeGreaterThan(100);
    }
  });
});
