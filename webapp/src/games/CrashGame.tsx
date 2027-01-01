import { useCallback, useEffect, useRef, useState } from "react";
import {
  crashMultiplierAt,
  crashPayout,
  crashPoint,
  crashTimeMs,
} from "@engine/crash/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { ActionButton, OutcomeBanner, StakePicker } from "@/components/ui";
import { RTP } from "@/data/games";
import { formatDrops, formatMult, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useAbandonGuard } from "@/state/useAbandonGuard";
import { useGameStore } from "@/state/store";

type Phase = "idle" | "flying" | "crashed" | "cashed";

interface CrashOutcome {
  win: boolean;
  payout: number;
  multiplier: number;
}

const MAX_MULT = 250;

const MILESTONES = [2, 3, 5, 10, 25, 50, 100, 250] as const;

function progressFor(multiplier: number): number {
  const level = Math.log(Math.max(1, multiplier)) / Math.log(MAX_MULT);
  return Math.pow(Math.max(0, Math.min(1, level)), 1.35);
}

export function CrashGame({ onBack }: { onBack: () => void }) {
  const { beginRound, settleRound } = useGameStore();
  const guard = useAbandonGuard("crash");
  const [stake, setStake] = useState(10);
  const [phase, setPhase] = useState<Phase>("idle");
  const [multiplier, setMultiplier] = useState(1);
  const [outcome, setOutcome] = useState<CrashOutcome | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const rafRef = useRef<number | null>(null);
  const crashPointRef = useRef<number>(1.96);
  const startedAtRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, []);

  const finishCrash = useCallback(
    (cp: number, roundStake: number) => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      setMultiplier(cp);
      setPhase("crashed");
      setOutcome({ win: false, payout: 0, multiplier: cp });
      setHistory((prev) => [cp, ...prev].slice(0, 9));
      guard.clearActive();
      settleRound("crash", roundStake, 0, {
        multiplier: cp,
        detail: `краш на ${formatMult(cp)}`,
      });
      haptic("error");
    },
    [guard, settleRound],
  );

  const start = () => {
    if (phase === "flying") return;
    if (!beginRound(stake)) {
      setMessage("Не хватает дропсов — пополни демо-баланс.");
      return;
    }
    guard.markActive(stake);
    setMessage(null);
    setOutcome(null);
    setPhase("flying");
    setMultiplier(1);
    const cp = crashPoint(RTP, Math.random);
    crashPointRef.current = cp;
    const started = performance.now();
    startedAtRef.current = started;
    haptic("tap");

    const loop = (now: number) => {
      const elapsed = now - started;
      if (elapsed >= crashTimeMs(cp)) {
        finishCrash(cp, stake);
        return;
      }
      setMultiplier(crashMultiplierAt(elapsed));
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
  };

  const cashout = () => {
    if (phase !== "flying") return;
    const elapsed = performance.now() - startedAtRef.current;
    const cp = crashPointRef.current;
    if (elapsed >= crashTimeMs(cp)) {
      finishCrash(cp, stake);
      return;
    }
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    const mult = Math.min(cp, crashMultiplierAt(elapsed));
    const payout = Math.max(1, crashPayout(stake, mult));
    setMultiplier(mult);
    setPhase("cashed");
    setOutcome({ win: true, payout, multiplier: mult });
    guard.clearActive();
    settleRound("crash", stake, payout, {
      multiplier: mult,
      detail: `кэшаут на ${formatMult(mult)}`,
    });
    haptic("success");
  };

  const livePayout = crashPayout(stake, Math.max(1, multiplier));
  const flying = phase === "flying";
  const crashed = phase === "crashed";
  const active = phase !== "idle";
  const shownMult = crashed && outcome ? outcome.multiplier : multiplier;
  const progress = active ? progressFor(shownMult) : 0;
  const toneClass = crashed ? "is-crashed" : phase === "cashed" ? "is-cashed" : "";

  return (
    <GameShell gameId="crash" onBack={onBack}>
      <section className={`stage stage-crash-game ${toneClass}`}>
        {history.length > 0 ? (
          <div className="crash-history" aria-label="Последние краши">
            {history.map((item, index) => (
              <span
                key={`${item}-${index}`}
                className={`crash-history-chip ${item >= 2 ? "is-high" : "is-low"}`}
              >
                {formatMult(item)}
              </span>
            ))}
          </div>
        ) : null}

        <div className="crash-scene-wrap" style={{ ["--p" as string]: progress }}>
          <div className="crash-bg" aria-hidden="true">
            <span className="crash-bg-grid" />
            <span className="crash-bg-orb crash-bg-orb-a" />
            <span className="crash-bg-orb crash-bg-orb-b" />
          </div>
          <div className="crash-hud">
            <strong
              className={[
                "crash-multiplier",
                crashed ? "is-crashed" : "",
                phase === "cashed" ? "is-cashed" : "",
              ].join(" ")}
            >
              {formatMult(shownMult)}
            </strong>
          </div>

          <div className="crash-chart" aria-hidden="true">
            {MILESTONES.map((milestone) => {
              const level = progressFor(milestone) * 100;
              const reached = shownMult >= milestone;
              return (
                <div
                  key={milestone}
                  className={`crash-milestone ${reached ? "is-reached" : ""}`}
                  style={{ bottom: `${level}%` }}
                >
                  <span className="crash-milestone-line" />
                  <span className="crash-milestone-label">×{milestone}</span>
                </div>
              );
            })}
            <div className="crash-bar-track">
              <span className="crash-bar-fill" style={{ height: `${progress * 100}%` }} />
              <span className="crash-bar-dot" style={{ bottom: `${progress * 100}%` }} />
            </div>
          </div>
        </div>

        {outcome ? (
          <OutcomeBanner
            tone={outcome.win ? "win" : "lose"}
            title={outcome.win ? formatSignedDrops(outcome.payout - stake) : formatSignedDrops(-stake)}
            subtitle={
              outcome.win
                ? `кэшаут на ${formatMult(outcome.multiplier)} · выплата ${formatDrops(outcome.payout)}`
                : `краш на ${formatMult(outcome.multiplier)} · ставка сгорела`
            }
          />
        ) : null}
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        {flying ? (
          <ActionButton
            onClick={cashout}
            hint={`множитель ${formatMult(multiplier)}`}
            className="crash-cashout-button"
          >
            Забрать {formatDrops(livePayout)}
          </ActionButton>
        ) : (
          <div className="dock-row">
            <StakePicker stake={stake} onChange={setStake} />
            <ActionButton onClick={start} hint={`до ×${MAX_MULT} · RTP 98%`}>
              {phase === "idle" ? "Старт" : "Ещё раз"}
            </ActionButton>
          </div>
        )}
      </BetDock>
    </GameShell>
  );
}
