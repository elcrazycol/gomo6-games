import { describe, expect, it } from "vitest";
import { renderHiLoTable, HILO_TABLE_HEIGHT, HILO_TABLE_WIDTH } from "./render";
import type { HiLoSession } from "./types";

const baseSession = (overrides: Partial<HiLoSession> = {}): HiLoSession => ({
  id: "abc12345",
  chatId: "chat",
  messageId: "msg",
  userId: "user",
  phase: "bet",
  stake: 0,
  deck: [],
  streak: 0,
  multiplier: 1,
  betSeq: 0,
  round: 0,
  ...overrides,
});

describe("hi-lo renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderHiLoTable(baseSession());
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.readUInt32BE(16)).toBe(HILO_TABLE_WIDTH);
    expect(png.readUInt32BE(20)).toBe(HILO_TABLE_HEIGHT);
  });

  it("renders every phase and result without throwing", () => {
    const cases: Array<Partial<HiLoSession>> = [
      { phase: "bet", notice: "payment_expired" },
      { phase: "awaiting_payment", stake: 10, paymentId: "pay" },
      {
        phase: "player",
        stake: 10,
        currentCard: { rank: 7, suit: 1 },
        streak: 2,
        multiplier: 4.25,
      },
      {
        phase: "done",
        stake: 10,
        currentCard: { rank: 9, suit: 0 },
        streak: 3,
        multiplier: 6.1,
        result: "cashout",
        payout: 61,
      },
      {
        phase: "done",
        stake: 10,
        currentCard: { rank: 7, suit: 2 },
        result: "tie",
        payout: 0,
      },
      {
        phase: "done",
        stake: 10,
        currentCard: { rank: 2, suit: 3 },
        result: "lose",
        payout: 0,
      },
      {
        phase: "done",
        stake: 10,
        currentCard: { rank: 10, suit: 0 },
        result: "cashout",
        payout: 20,
        notice: "payout_error",
      },
    ];
    for (const override of cases) {
      const png = renderHiLoTable(baseSession(override));
      expect(png.length).toBeGreaterThan(100);
    }
  });
});
