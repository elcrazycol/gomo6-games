import { describe, expect, it } from "vitest";
import { renderPokerTable, POKER_TABLE_HEIGHT, POKER_TABLE_WIDTH } from "./render";
import type { PokerSession } from "./types";

const card = (rank: number, suit = 0) => ({ rank, suit: suit as 0 | 1 | 2 | 3 });

const baseSession = (overrides: Partial<PokerSession> = {}): PokerSession => ({
  id: "abc12345",
  chatId: "chat",
  messageId: "msg",
  userId: "user",
  phase: "bet",
  stake: 0,
  deck: [],
  player: [],
  dealer: [],
  held: [false, false, false, false, false],
  betSeq: 0,
  round: 0,
  ...overrides,
});

describe("poker renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderPokerTable(baseSession());
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.readUInt32BE(16)).toBe(POKER_TABLE_WIDTH);
    expect(png.readUInt32BE(20)).toBe(POKER_TABLE_HEIGHT);
  });

  it("renders bet, draw with holds and showdown results without throwing", () => {
    const player = [card(1), card(13), card(12), card(11), card(10)];
    const dealer = [card(9), card(9, 1), card(4), card(4, 1), card(2)];
    const cases: Array<Partial<PokerSession>> = [
      { phase: "bet", notice: "payment_expired" },
      { phase: "draw", stake: 10, player, dealer, held: [true, true, false, false, true] },
      { phase: "draw", stake: 10, player, dealer },
      { phase: "done", stake: 10, player, dealer, result: "win", payout: 200 },
      { phase: "done", stake: 10, player, dealer, result: "push", payout: 10 },
      { phase: "done", stake: 10, player, dealer, result: "lose", payout: 0 },
      { phase: "done", stake: 10, player, dealer, result: "win", payout: 200, notice: "payout_error" },
    ];
    for (const override of cases) {
      const png = renderPokerTable(baseSession(override));
      expect(png.length).toBeGreaterThan(100);
    }
  });
});
