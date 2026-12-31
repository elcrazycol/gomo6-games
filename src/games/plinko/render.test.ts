import { describe, expect, it } from "vitest";
import { PLINKO_TABLE_HEIGHT, PLINKO_TABLE_WIDTH, renderPlinkoTable } from "./render";
import type { PlinkoSession } from "./types";

const baseSession = (overrides: Partial<PlinkoSession> = {}): PlinkoSession => ({
  id: "abc12345",
  chatId: "chat",
  messageId: "msg",
  userId: "user",
  phase: "bet",
  stake: 0,
  risk: "medium",
  steps: [],
  betSeq: 0,
  round: 0,
  ...overrides,
});

const path = [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0];

describe("plinko renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderPlinkoTable(baseSession());
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.readUInt32BE(16)).toBe(PLINKO_TABLE_WIDTH);
    expect(png.readUInt32BE(20)).toBe(PLINKO_TABLE_HEIGHT);
  });

  it("renders every risk, phase, animation frame and result without throwing", () => {
    const frames = [0, 2, 4, 6, 8, 10, 12];
    for (const risk of ["low", "medium", "high"] as const) {
      for (const step of frames) {
        const png = renderPlinkoTable(
          baseSession({
            phase: "dropping",
            stake: 10,
            risk,
            steps: path,
            bucket: 6,
            multiplier: 0.46,
            payout: 4,
          }),
          0.98,
          step,
        );
        expect(png.subarray(0, 8)).toEqual(
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        );
      }
    }

    const cases: Array<Partial<PlinkoSession>> = [
      { phase: "bet", notice: "payment_error" },
      { phase: "bet", notice: "payment_expired" },
      { phase: "bet", notice: "payment_cancelled" },
      {
        phase: "done",
        stake: 10,
        risk: "low",
        steps: path,
        bucket: 0,
        multiplier: 8.4,
        payout: 84,
      },
      {
        phase: "done",
        stake: 10,
        risk: "medium",
        steps: path,
        bucket: 6,
        multiplier: 0.25,
        payout: 2,
      },
      {
        phase: "done",
        stake: 10,
        risk: "high",
        steps: path,
        bucket: 0,
        multiplier: 172,
        payout: 1720,
      },
      {
        phase: "done",
        stake: 10,
        risk: "high",
        steps: path,
        bucket: 0,
        multiplier: 172,
        payout: 1720,
        notice: "payout_error",
      },
    ];
    for (const overrides of cases) {
      const png = renderPlinkoTable(baseSession(overrides));
      expect(png.subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
    }
  });
});
