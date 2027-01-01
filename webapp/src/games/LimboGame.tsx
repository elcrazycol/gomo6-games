import { useEffect, useRef, useState } from "react";
import {
  LIMBO_TARGETS,
  limboChance,
  limboPayout,
  limboRoll,
  limboTargetPayout,
  limboWin,
} from "@engine/limbo/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { ActionButton, OutcomeBanner, StakePicker } from "@/components/ui";
import { RTP } from "@/data/games";
import { formatDrops, formatMult, formatPercent, formatSigned, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

interface LimboOutcome {
  roll: number;
  win: boolean;
  payout: number;
}

export function LimboGame({ onBack }: { onBack: () => void }) {
  const { beginRound, settleRound } = useGameStore();
  const guard = useAbandonGuard("limbo");
  const [stake, setStake] = useState(10);
  const [target, setTarget] = useState(2);
  const [phase, setPhase] = useState<"idle" | "rolling" | "done">("idle");
  const [display, setDisplay] = useState(1);
  const [outcome, setOutcome] = useState<LimboOutcome | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const play = () => {
    if (phase === "rolling") return;
    if (!beginRound(stake)) {
      setMessage("Не хватает дропсов — пополни демо-баланс.");
      return;
    }
    guard.markActive(stake);
    setMessage(null);
    setOutcome(null);
    setPhase("rolling");
    const roll = limboRoll(RTP, Math.random);
    const win = limboWin(target, roll);
    const payout = limboPayout(stake, target, roll);
    const started = performance.now();
    const duration = 820;
    const frame = (now: number) => {
      const p = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const value = 1 + (Math.max(0.01, roll) * (win ? 1.08 : 1) - 1) * eased;
      setDisplay(p <= 1 ? value : roll);
      if (p < 1) {
        rafRef.current = requestAnimationFrame(frame);
        return;
      }
      rafRef.current = null;
      setDisplay(roll);
      guard.clearActive();
      settleRound("limbo", stake, payout, {
        multiplier: win ? target : 0,
        detail: `цель ${formatMult(target)} · выпало ${formatMult(roll)}`,
      });
      setOutcome({ roll, win, payout });
      setPhase("done");
      haptic(win ? "success" : "error");
    };
    rafRef.current = requestAnimationFrame(frame);
  };

  const win = outcome?.win ?? false;
  const chance = limboChance(target, RTP);
  const previewPayout = limboTargetPayout(stake, target);

  return (
    <GameShell gameId="limbo" onBack={onBack}>
      <section className="stage stage-limbo">
        <div className="stage-meta">
          <span>цель {formatMult(target)}</span>
          <span className="stage-meta-accent">шанс {formatPercent(chance, 0)}</span>
        </div>
        <div className={`limbo-number ${phase === "done" ? (win ? "is-win" : "is-lose") : ""}`}>
          <span className="limbo-number-label">
            {phase === "idle" ? "множитель" : phase === "rolling" ? "считаем…" : win ? "зашло" : "не хватило"}
          </span>
          <strong>{formatMult(phase === "done" && outcome ? outcome.roll : display)}</strong>
          <span className="limbo-target-chip">цель {formatMult(target)}</span>
        </div>
        {phase === "idle" ? (
          <div className="limbo-hint">
            Выбери цель. Если случайный множитель окажется не ниже — платит{" "}
            <b>{formatDrops(previewPayout)}</b>.
          </div>
        ) : phase === "done" && outcome ? (
          <OutcomeBanner
            tone={outcome.win ? "win" : "lose"}
            title={outcome.win ? formatSignedDrops(outcome.payout - stake) : formatSignedDrops(-stake)}
            subtitle={
              outcome.win
                ? `выпало ${formatMult(outcome.roll)} при цели ${formatMult(target)}`
                : `выпало ${formatMult(outcome.roll)}, нужно было ${formatMult(target)}`
            }
          />
        ) : (
          <div className="limbo-hint">Случайный множитель уже крутится…</div>
        )}
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        <div className="target-grid" role="group" aria-label="Цель">
          {LIMBO_TARGETS.map((value) => (
            <button
              key={value}
              type="button"
              className={`target-chip ${value === target ? "is-active" : ""}`}
              disabled={phase === "rolling"}
              onClick={() => {
                haptic("select");
                setTarget(value);
              }}
            >
              {formatMult(value)}
            </button>
          ))}
        </div>
        <div className="dock-row">
          <StakePicker stake={stake} onChange={setStake} disabled={phase === "rolling"} />
          <ActionButton
            onClick={play}
            disabled={phase === "rolling"}
            hint={`${formatPercent(chance, chance >= 0.1 ? 0 : 1)} · выигрыш ${previewPayout}`}
          >
            {phase === "rolling" ? "Считаем…" : phase === "done" ? "Ещё раз" : "Проверить"}
          </ActionButton>
        </div>
      </BetDock>
    </GameShell>
  );
}
