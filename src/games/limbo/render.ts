import { Canvas, type RGB } from "../../render/canvas";
import { limboChance, limboTargetPayout } from "./engine";
import type { LimboNotice, LimboSession } from "./types";

export const LIMBO_TABLE_WIDTH = 820;
export const LIMBO_TABLE_HEIGHT = 470;

const COLORS = {
  felt: [10, 62, 46] as RGB,
  feltDark: [6, 43, 33] as RGB,
  feltLine: [24, 102, 76] as RGB,
  panel: [8, 48, 37] as RGB,
  gold: [246, 196, 83] as RGB,
  cream: [246, 243, 232] as RGB,
  muted: [170, 204, 188] as RGB,
  loss: [214, 86, 68] as RGB,
};

function formatTarget(value: number): string {
  return `X${String(Math.round(value * 100) / 100)}`;
}

function formatRoll(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "X?";
  if (value >= 1000) return `X${Math.round(value)}`;
  return `X${(Math.round(value * 100) / 100).toFixed(2)}`;
}

function betNoticeLines(notice: LimboNotice | undefined): [string, string] {
  switch (notice) {
    case "payment_error":
      return ["PAYMENT ERROR", "CHOOSE STAKE BELOW"];
    case "payment_expired":
      return ["PAYMENT EXPIRED", "CHOOSE STAKE BELOW"];
    case "payment_cancelled":
      return ["PAYMENT CANCELLED", "CHOOSE STAKE BELOW"];
    default:
      return ["PLACE YOUR BET", "CHOOSE TARGET AND STAKE BELOW"];
  }
}

/** Draws the Limbo table: target, rolled multiplier and a status strip. */
export function renderLimboTable(session: LimboSession, rtp = 0.98): Buffer {
  const canvas = new Canvas(LIMBO_TABLE_WIDTH, LIMBO_TABLE_HEIGHT);
  canvas.fillRect(0, 0, LIMBO_TABLE_WIDTH, LIMBO_TABLE_HEIGHT, COLORS.felt);
  canvas.fillRect(0, LIMBO_TABLE_HEIGHT - 76, LIMBO_TABLE_WIDTH, 76, COLORS.feltDark);
  canvas.fillRect(0, LIMBO_TABLE_HEIGHT - 78, LIMBO_TABLE_WIDTH, 2, COLORS.gold);
  canvas.strokeRect(18, 14, LIMBO_TABLE_WIDTH - 36, LIMBO_TABLE_HEIGHT - 104, COLORS.feltLine, 1);
  canvas.strokeRect(24, 20, LIMBO_TABLE_WIDTH - 48, LIMBO_TABLE_HEIGHT - 116, COLORS.feltLine, 1);

  canvas.drawText("LIMBO", LIMBO_TABLE_WIDTH / 2, 18, COLORS.gold, 3, "center");

  // Central panel.
  const panelX = 170;
  const panelY = 72;
  const panelW = LIMBO_TABLE_WIDTH - panelX * 2;
  const panelH = 238;
  canvas.fillRoundedRect(panelX + 4, panelY + 5, panelW, panelH, 18, [3, 28, 21]);
  canvas.fillRoundedRect(panelX, panelY, panelW, panelH, 18, COLORS.panel);
  canvas.strokeRoundedRect(panelX, panelY, panelW, panelH, 18, COLORS.feltLine, 1);
  canvas.strokeRoundedRect(panelX + 6, panelY + 6, panelW - 12, panelH - 12, 14, COLORS.feltLine, 1);

  const done = session.phase === "done";
  const win = done && session.win === true;

  if (!done) {
    canvas.drawText("TARGET", LIMBO_TABLE_WIDTH / 2, panelY + 26, COLORS.muted, 2, "center");
    canvas.drawText(formatTarget(session.target), LIMBO_TABLE_WIDTH / 2, panelY + 66, COLORS.gold, 6, "center");
    const chance = Math.round(limboChance(session.target, rtp) * 100);
    canvas.drawText(
      `CHANCE ${chance}% / ROLL ${formatTarget(session.target)} OR HIGHER`,
      LIMBO_TABLE_WIDTH / 2,
      panelY + 154,
      COLORS.muted,
      2,
      "center",
    );
    if (session.stake > 0) {
      const payout = limboTargetPayout(session.stake, session.target);
      canvas.drawText(
        `BET ${session.stake} DROPS / WIN ${payout}`,
        LIMBO_TABLE_WIDTH / 2,
        panelY + 190,
        COLORS.cream,
        2,
        "center",
      );
    } else {
      canvas.drawText("PICK A TARGET BELOW", LIMBO_TABLE_WIDTH / 2, panelY + 190, COLORS.muted, 2, "center");
    }
  } else {
    canvas.drawText("YOUR ROLL", LIMBO_TABLE_WIDTH / 2, panelY + 26, COLORS.muted, 2, "center");
    canvas.drawText(
      formatRoll(session.roll),
      LIMBO_TABLE_WIDTH / 2,
      panelY + 66,
      win ? COLORS.gold : COLORS.loss,
      6,
      "center",
    );
    canvas.drawText(
      `TARGET ${formatTarget(session.target)}`,
      LIMBO_TABLE_WIDTH / 2,
      panelY + 154,
      COLORS.cream,
      2,
      "center",
    );
    canvas.drawText(
      win ? "WIN" : "LOSE",
      LIMBO_TABLE_WIDTH / 2,
      panelY + 190,
      win ? COLORS.gold : COLORS.loss,
      3,
      "center",
    );
  }

  let line1 = "";
  let line2 = "";
  let line2Color: RGB = COLORS.muted;
  if (!done) {
    [line1, line2] = betNoticeLines(session.notice);
  } else if (session.notice === "payout_error") {
    line1 = "PAYOUT ERROR";
    line2 = "PLEASE TRY AGAIN LATER";
  } else if (win) {
    const profit = (session.payout ?? 0) - session.stake;
    line1 = `BET ${session.stake} DROPS / TARGET ${formatTarget(session.target)}`;
    line2 = `YOU WIN +${profit}`;
    line2Color = COLORS.gold;
  } else {
    line1 = `BET ${session.stake} DROPS / TARGET ${formatTarget(session.target)}`;
    line2 = `YOU LOSE ${session.stake}`;
    line2Color = COLORS.loss;
  }

  canvas.drawText(line1, LIMBO_TABLE_WIDTH / 2, LIMBO_TABLE_HEIGHT - 58, COLORS.cream, 2, "center");
  if (line2) {
    canvas.drawText(line2, LIMBO_TABLE_WIDTH / 2, LIMBO_TABLE_HEIGHT - 34, line2Color, 2, "center");
  }
  return canvas.toPng();
}
