import { describe, expect, it } from "vitest";
import { LIMBO_TABLE_HEIGHT, LIMBO_TABLE_WIDTH, renderLimboTable } from "./render";
import type { LimboSession } from "./types";

const baseSession = (overrides: Partial<LimboSession> = {}): LimboSession => ({
  id: "abc12345",
  chatId: "chat",
  messageId: "msg",
  userId: "user",
  phase: "bet",
  stake: 0,
  target: 2,
  betSeq: 0,
  round: 0,
  ...overrides,
});

describe("limbo renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderLimboTable(baseSession());
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.readUInt32BE(16)).toBe(LIMBO_TABLE_WIDTH);
    expect(png.readUInt32BE(20)).toBe(LIMBO_TABLE_HEIGHT);
  });

  it("renders every phase, target and result without throwing", () => {
    const cases: Array<Partial<LimboSession>> = [
      { phase: "bet", target: 1.5 },
      { phase: "bet", target: 100, notice: "payment_error" },
      { phase: "bet", target: 2, notice: "payment_expired" },
      { phase: "bet", target: 5, notice: "payment_cancelled" },
      {
        phase: "done",
        stake: 10,
        target: 5,
        roll: 9.8,
        win: true,
        payout: 50,
      },
      {
        phase: "done",
        stake: 10,
        target: 2,
        roll: 1.96,
        win: false,
        payout: 0,
      },
      {
        phase: "done",
        stake: 10,
        target: 100,
        roll: 9999.5,
        win: true,
        payout: 1000,
      },
      {
        phase: "done",
        stake: 10,
        target: 5,
        roll: 9.8,
        win: true,
        payout: 50,
        notice: "payout_error",
      },
    ];
    for (const overrides of cases) {
      const png = renderLimboTable(baseSession(overrides));
      expect(png.subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
    }
  });
});
