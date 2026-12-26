import { describe, expect, it } from "vitest";
import { renderBlackjackTable, BLACKJACK_TABLE_HEIGHT, BLACKJACK_TABLE_WIDTH } from "./render";
import type { BlackjackSession } from "./types";

const baseSession = (overrides: Partial<BlackjackSession> = {}): BlackjackSession => ({
  id: "abc12345",
  chatId: "chat",
  messageId: "msg",
  userId: "user",
  phase: "bet",
  stake: 0,
  deck: [],
  player: [],
  dealer: [],
  dealerRevealed: false,
  betSeq: 0,
  round: 0,
  ...overrides,
});

describe("blackjack renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderBlackjackTable(baseSession());
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.readUInt32BE(16)).toBe(BLACKJACK_TABLE_WIDTH);
    expect(png.readUInt32BE(20)).toBe(BLACKJACK_TABLE_HEIGHT);
  });

  it("renders every phase without throwing", () => {
    const phases: Array<Partial<BlackjackSession>> = [
      { phase: "bet", notice: "payment_expired" },
      { phase: "awaiting_payment", stake: 25, paymentId: "pay" },
      { phase: "player", stake: 10, player: [{ rank: 10, suit: 0 }, { rank: 1, suit: 1 }], dealer: [{ rank: 7, suit: 2 }, { rank: 13, suit: 3 }] },
      { phase: "player", stake: 10, player: [{ rank: 9, suit: 2 }, { rank: 7, suit: 3 }], dealer: [{ rank: 10, suit: 0 }, { rank: 6, suit: 1 }] },
      { phase: "done", stake: 10, result: "win", payout: 20, player: [{ rank: 9, suit: 2 }, { rank: 8, suit: 3 }], dealer: [{ rank: 10, suit: 0 }, { rank: 7, suit: 1 }], dealerRevealed: true },
      { phase: "done", stake: 10, result: "bust", payout: 0, player: [{ rank: 10, suit: 0 }, { rank: 10, suit: 1 }, { rank: 5, suit: 2 }], dealer: [{ rank: 8, suit: 0 }, { rank: 7, suit: 1 }], dealerRevealed: true },
      { phase: "done", stake: 10, result: "win", payout: 20, notice: "payout_error", player: [{ rank: 9, suit: 2 }, { rank: 8, suit: 3 }], dealer: [{ rank: 10, suit: 0 }, { rank: 7, suit: 1 }], dealerRevealed: true },
    ];
    for (const override of phases) {
      const png = renderBlackjackTable(baseSession(override));
      expect(png.length).toBeGreaterThan(100);
    }
  });
});
