import { useCallback, useEffect, useRef, useState } from "react";
import {
  crashMultiplierAt,
  crashPayout,
  crashPoint,
  crashTimeMs,
} from "@engine/crash/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { RocketBurst, RocketIcon } from "@/components/Rocket";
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

const STARS = Array.from({ length: 64 }, (_, i) => ({
  left: ((i * 137.5) % 1000) / 10,
  top: ((i * 71.3) % 1000) / 10,
  size: i % 9 === 0 ? 2.6 : i % 4 === 0 ? 1.8 : 1.2,
  opacity: 0.18 + ((i * 17) % 50) / 100,
}));

function progressFor(multiplier: number): number {
  return Math.max(0, Math.min(1, Math.log(Math.max(1, multiplier)) / Math.log(20)));
}

/** Percent-based coordinates (0..100) so the scene fits any viewport. */
function pointAt(progress: number): { x: number; y: number } {
  const p = Math.max(0, Math.min(1, progress));
  return { x: 13 + p * 70, y: 84 - Math.pow(p, 0.86) * 62 };
}

function makePath(progress: number, stepsOverride?: number): string {
  const p = Math.max(0, Math.min(1, progress));
  if (p <= 0) return "";
  const steps = stepsOverride ?? Math.max(2, Math.floor(p * 48));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const pt = pointAt((p * i) / steps);
    return `${i === 0 ? "M" : "L"}${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`;
  }).join(" ");
}

const GUIDE_PATH = makePath(1, 48);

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
  const pos = pointAt(progress);
  const angle = -16 - progress * 20;
  const statusLabel =
    phase === "idle"
      ? "готов к взлёту"
      : flying
        ? "множитель растёт"
        : crashed
          ? "ракета взорвалась"
          : "ставка забрана";

  return (
    <GameShell gameId="crash" onBack={onBack}>
      <section className="stage stage-crash-game">
        <div className="crash-history" aria-label="Последние краши">
          {history.length === 0 ? (
            <span className="crash-history-empty">последние краши появятся здесь</span>
          ) : (
            history.map((item, index) => (
              <span
                key={`${item}-${index}`}
                className={`crash-history-chip ${item >= 2 ? "is-high" : "is-low"}`}
              >
                {formatMult(item)}
              </span>
            ))
          )}
        </div>

        <div className="crash-scene-wrap">
          <div className="crash-planet" aria-hidden="true" />
          <div className="crash-horizon" aria-hidden="true" />
          <div className="crash-stars" aria-hidden="true">
            {STARS.map((star, i) => (
              <span
                key={i}
                style={{
                  left: `${star.left}%`,
                  top: `${star.top}%`,
                  width: star.size,
                  height: star.size,
                  opacity: star.opacity,
                }}
              />
            ))}
          </div>

          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="crash-trail-svg" aria-hidden="true">
            <path
              d={GUIDE_PATH}
              fill="none"
              stroke="#F5F1E8"
              strokeWidth="1.2"
              strokeDasharray="2 8"
              vectorEffect="non-scaling-stroke"
              opacity="0.24"
            />
            {active && progress > 0 ? (
              <>
                <path
                  d={makePath(progress)}
                  fill="none"
                  stroke="#FF5A1F"
                  strokeWidth="14"
                  vectorEffect="non-scaling-stroke"
                  opacity="0.16"
                  strokeLinecap="round"
                />
                <path
                  d={makePath(progress)}
                  fill="none"
                  stroke="#FFD166"
                  strokeWidth="3.4"
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                />
              </>
            ) : null}
          </svg>

          {crashed ? (
            <div
              className="crash-burst-wrap"
              style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
              aria-hidden="true"
            >
              <RocketBurst className="crash-burst" />
            </div>
          ) : (
            <div
              className={`crash-rocket-wrap ${flying ? "is-flying" : ""}`}
              style={{
                left: `${pos.x}%`,
                top: `${pos.y}%`,
                transform: `translate(-50%, -50%) rotate(${angle}deg)`,
              }}
              aria-hidden="true"
            >
              <RocketIcon className="crash-rocket" />
            </div>
          )}

          <div className="crash-hud">
            <span className="crash-status">{statusLabel}</span>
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
              {phase === "idle" ? "Запустить ракету" : "Ещё раз"}
            </ActionButton>
          </div>
        )}
      </BetDock>
    </GameShell>
  );
}
