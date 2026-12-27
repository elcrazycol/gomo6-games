import { describe, expect, it } from "vitest";
import { MINES_TABLE_HEIGHT, MINES_TABLE_WIDTH, renderMinesTable } from "./render";
import type { MinesSession } from "./types";

const baseSession = (overrides: Partial<MinesSession> = {}): MinesSession => ({
  id: "abc12345",
  chatId: "chat",
  messageId: "msg",
  userId: "user",
  phase: "bet",
  stake: 0,
  mines: 5,
  mineCells: [],
  opened: [],
  betSeq: 0,
  round: 0,
  ...overrides,
});

describe("mines renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderMinesTable(baseSession());
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.readUInt32BE(16)).toBe(MINES_TABLE_WIDTH);
    expect(png.readUInt32BE(20)).toBe(MINES_TABLE_HEIGHT);
  });

  it("renders every phase and result without throwing", () => {
    const cases: Array<Partial<MinesSession>> = [
      { phase: "bet", notice: "payment_error" },
      { phase: "bet", notice: "payment_expired" },
      { phase: "player", stake: 10, mines: 3, mineCells: [1, 2, 3] },
      {
        phase: "player",
        stake: 10,
        mines: 3,
        mineCells: [1, 2, 3],
        opened: [0, 4, 5],
      },
      {
        phase: "done",
        stake: 10,
        mines: 3,
        mineCells: [1, 2, 3],
        opened: [0, 4],
        hitCell: 1,
        result: "lose",
        payout: 0,
      },
      {
        phase: "done",
        stake: 10,
        mines: 3,
        mineCells: [1, 2, 3],
        opened: [0, 4, 5],
        result: "cashout",
        payout: 20,
      },
      {
        phase: "done",
        stake: 10,
        mines: 3,
        mineCells: [1, 2, 3],
        opened: [0],
        result: "cashout",
        payout: 11,
        notice: "payout_error",
      },
    ];
    for (const overrides of cases) {
      const png = renderMinesTable(baseSession(overrides));
      expect(png.subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
    }
  });
});
