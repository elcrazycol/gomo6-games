import { useState } from "react";
import {
  DEFAULT_MINES,
  MINE_PRESETS,
  MINES_CELLS,
  MINES_GRID_SIZE,
  getMinesOdds,
  minesMultiplier,
  minesPayout,
} from "@engine/mines/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { ActionButton, OutcomeBanner, Segmented, StakePicker } from "@/components/ui";
import { RTP } from "@/data/games";
import { api, errorMessage } from "@/lib/api";
import { formatDrops, formatMult, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

interface MinesOutcome {
  type: "cashout" | "boom";
  payout: number;
  multiplier: number;
}

export function MinesGame({ onBack }: { onBack: () => void }) {
  const { refresh } = useGameStore();
  const guard = useAbandonGuard("mines");
  const [roundId, setRoundId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stake, setStake] = useState(10);
  const [preset, setPreset] = useState<number>(DEFAULT_MINES);
  const [phase, setPhase] = useState<"idle" | "playing" | "done">("idle");
  const [mines, setMines] = useState<number[]>([]);
  const [opened, setOpened] = useState<number[]>([]);
  const [hitCell, setHitCell] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<MinesOutcome | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{ roundId: string; mines: number; balance: number }>(
        "/mines/start",
        { stake, mines: preset },
      );
      setRoundId(res.roundId);
      guard.markActive(res.roundId);
      setOutcome(null);
      setHitCell(null);
      setMines([]);
      setOpened([]);
      setPhase("playing");
      void refresh();
      haptic("tap");
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const cashout = async () => {
    if (phase !== "playing" || opened.length === 0 || !roundId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{ payout: number; multiplier: number; balance: number }>(
        "/mines/cashout",
        { roundId },
      );
      setPhase("done");
      setOutcome({ type: "cashout", payout: res.payout, multiplier: res.multiplier });
      guard.clearActive();
      void refresh();
      haptic("success");
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const openCell = async (index: number) => {
    if (phase !== "playing" || opened.includes(index) || !roundId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{
        hit: boolean;
        cell: number;
        opened: number[];
        mines?: number[];
        settled: boolean;
        payout: number;
        multiplier: number;
        balance: number;
      }>("/mines/open", { roundId, cell: index });
      void refresh();
      if (res.hit) {
        setHitCell(index);
        setMines(res.mines ?? []);
        setOpened(res.opened);
        setPhase("done");
        setOutcome({ type: "boom", payout: 0, multiplier: 0 });
        guard.clearActive();
        haptic("error");
        return;
      }
      setOpened(res.opened);
      if (res.settled) {
        setPhase("done");
        setOutcome({ type: "cashout", payout: res.payout, multiplier: res.multiplier });
        guard.clearActive();
        haptic("success");
      } else {
        haptic("select");
      }
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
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
                disabled={phase !== "playing" || order >= 0 || busy}
                className={[
                  "mine-cell",
                  order >= 0 ? "is-open" : "",
                  revealed && !wasSafe ? "is-mine" : "",
                  isHit ? "is-hit" : "",
                  phase === "done" && wasSafe ? "is-safe" : "",
                ].join(" ")}
                onClick={() => void openCell(index)}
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
              onClick={() => void cashout()}
              disabled={opened.length === 0 || busy}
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
              <ActionButton
                onClick={() => void start()}
                disabled={busy}
                hint={`ставка ${stake} · ${preset} мин`}
              >
                {busy ? "Загрузка…" : phase === "done" ? "Ещё раз" : "Открыть поле"}
              </ActionButton>
            </div>
          </>
        )}
      </BetDock>
    </GameShell>
  );
}
