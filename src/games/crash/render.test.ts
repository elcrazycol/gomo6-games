import { describe, expect, it } from "vitest";
import { CRASH_TABLE_HEIGHT, CRASH_TABLE_WIDTH, renderCrashTable } from "./render";
import type { CrashSession } from "./types";

const baseSession = (overrides: Partial<CrashSession> = {}): CrashSession => ({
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

describe("crash renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderCrashTable(baseSession());
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    expect(png.readUInt32BE(16)).toBe(CRASH_TABLE_WIDTH);
    expect(png.readUInt32BE(20)).toBe(CRASH_TABLE_HEIGHT);
  });

  it("renders every phase, notice and result without throwing", () => {
    const cases: Array<Partial<CrashSession>> = [
      { phase: "bet" },
      { phase: "bet", notice: "payment_error" },
      { phase: "bet", notice: "payment_expired" },
      { phase: "bet", notice: "payment_cancelled" },
      {
        phase: "flying",
        stake: 10,
        crashPoint: 5,
        startedAt: 0,
        crashAtMs: 4000,
        multiplier: 1,
      },
      {
        phase: "flying",
        stake: 10,
        crashPoint: 5,
        startedAt: 0,
        crashAtMs: 4000,
        multiplier: 1.49,
      },
      {
        phase: "flying",
        stake: 10,
        crashPoint: 50,
        startedAt: 0,
        crashAtMs: 9000,
        multiplier: 12.34,
      },
      {
        phase: "done",
        stake: 10,
        crashPoint: 5,
        result: "cashout",
        cashedOutMultiplier: 1.82,
        multiplier: 1.82,
        payout: 18,
      },
      {
        phase: "done",
        stake: 10,
        crashPoint: 1.96,
        result: "crash",
        multiplier: 1.96,
        payout: 0,
      },
      {
        phase: "done",
        stake: 10,
        crashPoint: 50,
        result: "crash",
        multiplier: 50,
        payout: 0,
      },
      {
        phase: "done",
        stake: 10,
        crashPoint: 5,
        result: "cashout",
        cashedOutMultiplier: 1.82,
        multiplier: 1.82,
        payout: 18,
        notice: "payout_error",
      },
    ];
    for (const overrides of cases) {
      const png = renderCrashTable(baseSession(overrides));
      expect(png.subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
    }
  });
});
