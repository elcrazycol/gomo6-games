import { useState } from "react";
import {
  DEFAULT_MINES,
  MINE_PRESETS,
  MINES_CELLS,
  MINES_GRID_SIZE,
  getMinesOdds,
  minesMultiplier,
  minesPayout,
  placeMines,
} from "@engine/mines/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { ActionButton, OutcomeBanner, Segmented, StakePicker } from "@/components/ui";
import { RTP } from "@/data/games";
import { formatDrops, formatMult, formatSigned, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

interface MinesOutcome {
  type: "cashout" | "boom";
  payout: number;
  multiplier: number;
}

export function MinesGame({ onBack }: { onBack: () => void }) {
  const { beginRound, settleRound } = useGameStore();
  const guard = useAbandonGuard("mines");
  const [stake, setStake] = useState(10);
  const [preset, setPreset] = useState<number>(DEFAULT_MINES);
  const [phase, setPhase] = useState<"idle" | "playing" | "done">("idle");
  const [mines, setMines] = useState<number[]>([]);
  const [opened, setOpened] = useState<number[]>([]);
  const [hitCell, setHitCell] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<MinesOutcome | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const start = () => {
    if (!beginRound(stake)) {
      setMessage("Не хватает дропсов — пополни демо-баланс.");
      return;
    }
    guard.markActive(stake);
    setMessage(null);
    setOutcome(null);
    setHitCell(null);
    setMines(placeMines(preset));
    setOpened([]);
    setPhase("playing");
    haptic("tap");
  };

  const cashout = () => {
    if (phase !== "playing" || opened.length === 0) return;
    const multiplier = minesMultiplier(preset, opened.length, RTP);
    const payout = minesPayout(stake, preset, opened.length, RTP);
    setPhase("done");
    setOutcome({ type: "cashout", payout, multiplier });
    guard.clearActive();
    settleRound("mines", stake, payout, {
      multiplier,
      detail: `${opened.length} клеток · ${preset} мин`,
    });
    haptic("success");
  };

  const openCell = (index: number) => {
    if (phase !== "playing" || opened.includes(index)) return;
    if (mines.includes(index)) {
      setHitCell(index);
      setPhase("done");
      setOutcome({ type: "boom", payout: 0, multiplier: 0 });
      guard.clearActive();
      settleRound("mines", stake, 0, { detail: `мина на ${preset} из 25` });
      haptic("error");
      return;
    }
    const nextOpened = [...opened, index];
    setOpened(nextOpened);
    const safeCount = MINES_CELLS - preset;
    if (nextOpened.length >= safeCount) {
      const multiplier = minesMultiplier(preset, nextOpened.length, RTP);
      const payout = minesPayout(stake, preset, nextOpened.length, RTP);
      setPhase("done");
      setOutcome({ type: "cashout", payout, multiplier });
      guard.clearActive();
      settleRound("mines", stake, payout, {
        multiplier,
        detail: "поле очищено",
      });
      haptic("success");
    } else {
      haptic("select");
    }
  };

  const currentMultiplier = opened.length > 0 ? minesMultiplier(preset, opened.length, RTP) : 1;
  const currentPayout = minesPayout(stake, preset, opened.length, RTP);
  const odds = getMinesOdds(stake, preset, opened.length, RTP);
  const showMines = phase === "done";

  return (
    <GameShell gameId="mines" onBack={onBack}>
      <section className="stage stage-mines">
        <div className="stage-meta">
          <span>{preset} {preset === 1 ? "мина" : preset < 5 ? "мины" : "мин"} · поле 5×5</span>
          <span className="stage-meta-accent">
            {phase === "playing" ? formatMult(currentMultiplier) : `×${odds.nextSafeChance.toFixed(2)} шанс`}
          </span>
        </div>
        <div className="mines-grid" role="grid" aria-label="Поле Mines">
          {Array.from({ length: MINES_GRID_SIZE * MINES_GRID_SIZE }, (_, index) => {
            const order = opened.indexOf(index);
            const isMine = mines.includes(index);
            const revealed = showMines && isMine;
            const isHit = hitCell === index;
            const wasSafe = showMines && opened.includes(index);
            return (
              <button
                key={index}
                type="button"
                disabled={phase !== "playing" || order >= 0}
                className={[
                  "mine-cell",
                  order >= 0 ? "is-open" : "",
                  revealed && !wasSafe ? "is-mine" : "",
                  isHit ? "is-hit" : "",
                  phase === "done" && wasSafe ? "is-safe" : "",
                ].join(" ")}
                onClick={() => openCell(index)}
              >
                {order >= 0 ? <span>{order + 1}</span> : null}
                {revealed ? <b>{isHit ? "✹" : "✕"}</b> : null}
                {phase === "playing" && order < 0 ? <i /> : null}
              </button>
            );
          })}
        </div>
        {outcome ? (
          <OutcomeBanner
            tone={outcome.type === "cashout" ? "win" : "lose"}
            title={
              outcome.type === "cashout"
                ? formatSignedDrops(outcome.payout - stake)
                : formatSignedDrops(-stake)
            }
            subtitle={
              outcome.type === "cashout"
                ? `${formatMult(outcome.multiplier)} · выплата ${formatDrops(outcome.payout)}`
                : "мина. Ставка сгорела"
            }
          />
        ) : null}
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        {phase === "playing" ? (
          <div className="dock-row">
            <div className="dock-readout">
              <span>открыто {opened.length} из {MINES_CELLS - preset}</span>
              <strong>{opened.length ? formatDrops(currentPayout) : "—"}</strong>
            </div>
            <ActionButton
              onClick={cashout}
              disabled={opened.length === 0}
              variant={opened.length ? "primary" : "quiet"}
              hint={opened.length ? `множитель ${formatMult(currentMultiplier)}` : "открой клетку"}
            >
              {opened.length ? `Забрать ${formatDrops(currentPayout)}` : "Открой клетку"}
            </ActionButton>
          </div>
        ) : (
          <>
            <Segmented
              value={String(preset)}
              onChange={(value) => setPreset(Number(value))}
              options={MINE_PRESETS.map((count) => ({
                value: String(count),
                label: <><span>{count} мин</span><em>×{minesMultiplier(count, 1, RTP).toFixed(2)}+</em></>,
              }))}
            />
            <div className="dock-row">
              <StakePicker stake={stake} onChange={setStake} />
              <ActionButton onClick={start} hint={`ставка ${stake} · ${preset} мин`}>
                {phase === "done" ? "Ещё раз" : "Открыть поле"}
              </ActionButton>
            </div>
          </>
        )}
      </BetDock>
    </GameShell>
  );
}
