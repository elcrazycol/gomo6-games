import { describe, expect, it } from "vitest";
import { BACCARAT_TABLE_HEIGHT, BACCARAT_TABLE_WIDTH, renderBaccaratTable } from "./render";
import type { BaccaratSession } from "./types";

const baseSession = (overrides: Partial<BaccaratSession> = {}): BaccaratSession => ({
  id: "abc12345",
  chatId: "chat",
  messageId: "msg",
  userId: "user",
  phase: "bet",
  stake: 0,
  bet: "player",
  deck: [],
  player: [],
  banker: [],
  betSeq: 0,
  round: 0,
  ...overrides,
});

describe("baccarat renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderBaccaratTable(baseSession());
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.readUInt32BE(16)).toBe(BACCARAT_TABLE_WIDTH);
    expect(png.readUInt32BE(20)).toBe(BACCARAT_TABLE_HEIGHT);
  });

  it("renders every phase and result without throwing", () => {
    const player = [
      { rank: 9, suit: 1 as const },
      { rank: 13, suit: 0 as const },
    ];
    const banker = [
      { rank: 6, suit: 2 as const },
      { rank: 3, suit: 3 as const },
    ];
    const cases: Array<Partial<BaccaratSession>> = [
      { phase: "bet" },
      { phase: "bet", notice: "payment_error" },
      { phase: "bet", notice: "payment_expired" },
      {
        phase: "done",
        stake: 10,
        bet: "player",
        player,
        banker,
        playerTotal: 9,
        bankerTotal: 9,
        result: "tie",
        natural: true,
        payout: 10,
      },
      {
        phase: "done",
        stake: 10,
        bet: "banker",
        player,
        banker,
        playerTotal: 9,
        bankerTotal: 9,
        result: "tie",
        natural: true,
        payout: 19,
      },
      {
        phase: "done",
        stake: 10,
        bet: "tie",
        player,
        banker,
        playerTotal: 9,
        bankerTotal: 9,
        result: "tie",
        payout: 90,
      },
      {
        phase: "done",
        stake: 10,
        bet: "player",
        player,
        banker,
        playerTotal: 4,
        bankerTotal: 8,
        result: "banker",
        payout: 0,
      },
      {
        phase: "done",
        stake: 10,
        bet: "player",
        player,
        banker,
        playerTotal: 9,
        bankerTotal: 8,
        result: "player",
        payout: 20,
        notice: "payout_error",
      },
    ];
    for (const overrides of cases) {
      const png = renderBaccaratTable(baseSession(overrides));
      expect(png.subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
    }
  });
});
