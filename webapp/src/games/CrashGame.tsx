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

type Phase = "idle" | "flying" | "cashed" | "revealing" | "crashed";

interface CrashOutcome {
  win: boolean;
  payout: number;
  multiplier: number;
}

const MAX_MULT = 250;

const MILESTONES = [2, 3, 5, 10, 25, 50, 100, 250] as const;

/** Next camera range (1..N) that keeps the multiplier inside the frame. */
function viewTargetFor(multiplier: number): number {
  return MILESTONES.find((milestone) => multiplier <= milestone * 0.86) ?? MAX_MULT;
}

function progressOn(multiplier: number, viewMax: number): number {
  return Math.max(0, Math.min(1, Math.log(Math.max(1, multiplier)) / Math.log(Math.max(2, viewMax))));
}

export function CrashGame({ onBack }: { onBack: () => void }) {
  const { beginRound, settleRound } = useGameStore();
  const guard = useAbandonGuard("crash");
  const [stake, setStake] = useState(10);
  const [phase, setPhase] = useState<Phase>("idle");
  const [multiplier, setMultiplier] = useState(1);
  const [viewMax, setViewMax] = useState(2);
  const [outcome, setOutcome] = useState<CrashOutcome | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const rafRef = useRef<number | null>(null);
  const crashPointRef = useRef<number>(1.96);
  const startedAtRef = useRef<number>(0);
  const viewRef = useRef(2);
  const lastFrameRef = useRef(0);
  const revealTimerRef = useRef<number | null>(null);
  const revealRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (revealTimerRef.current !== null) window.clearTimeout(revealTimerRef.current);
      if (revealRafRef.current !== null) cancelAnimationFrame(revealRafRef.current);
      rafRef.current = null;
      revealTimerRef.current = null;
      revealRafRef.current = null;
    };
  }, []);

  const finishCrash = useCallback(
    (cp: number, roundStake: number) => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      const finalView = Math.max(viewRef.current, viewTargetFor(cp));
      viewRef.current = finalView;
      setViewMax(finalView);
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
    if (phase === "flying" || phase === "revealing") return;
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    if (revealRafRef.current !== null) {
      cancelAnimationFrame(revealRafRef.current);
      revealRafRef.current = null;
    }
    if (!beginRound(stake)) {
      setMessage("Не хватает дропсов — пополни демо-баланс.");
      return;
    }
    guard.markActive(stake);
    setMessage(null);
    setOutcome(null);
    setPhase("flying");
    setMultiplier(1);
    viewRef.current = 2;
    setViewMax(2);
    lastFrameRef.current = 0;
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
      const nextMultiplier = crashMultiplierAt(elapsed);
      const targetView = viewTargetFor(nextMultiplier);
      const dt = lastFrameRef.current
        ? Math.min(0.05, Math.max(0.001, (now - lastFrameRef.current) / 1000))
        : 0.016;
      lastFrameRef.current = now;
      const currentView = viewRef.current;
      if (Math.abs(targetView - currentView) > 0.005) {
        const smoothed = currentView + (targetView - currentView) * (1 - Math.exp(-dt * 6.5));
        viewRef.current = smoothed;
        setViewMax(smoothed);
      }
      setMultiplier(nextMultiplier);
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

    if (cp > mult + 0.005) {
      revealTimerRef.current = window.setTimeout(() => {
        revealTimerRef.current = null;
        setPhase("revealing");
        const logStart = Math.log(Math.max(1, mult));
        const logEnd = Math.log(Math.max(mult, cp));
        const duration = Math.min(780, Math.max(360, 260 + (logEnd - logStart) * 240));
        const revealStart = performance.now();
        let last = 0;
        const revealLoop = (now: number) => {
          const t = Math.min(1, (now - revealStart) / duration);
          const eased = 1 - Math.pow(1 - t, 3);
          const value = t >= 1 ? cp : Math.exp(logStart + (logEnd - logStart) * eased);
          const targetView = viewTargetFor(value);
          const dt = last ? Math.min(0.05, Math.max(0.001, (now - last) / 1000)) : 0.016;
          last = now;
          if (Math.abs(targetView - viewRef.current) > 0.001) {
            const smoothed =
              viewRef.current + (targetView - viewRef.current) * (1 - Math.exp(-dt * 10));
            viewRef.current = smoothed;
            setViewMax(smoothed);
          }
          setMultiplier(value);
          if (t >= 1) {
            const finalView = Math.max(viewRef.current, viewTargetFor(cp));
            viewRef.current = finalView;
            setViewMax(finalView);
            setMultiplier(cp);
            setPhase("crashed");
            setHistory((prev) => [cp, ...prev].slice(0, 9));
            revealRafRef.current = null;
            return;
          }
          revealRafRef.current = requestAnimationFrame(revealLoop);
        };
        revealRafRef.current = requestAnimationFrame(revealLoop);
      }, 850);
    }
  };

  const livePayout = crashPayout(stake, Math.max(1, multiplier));
  const flying = phase === "flying";
  const crashed = phase === "crashed";
  const active = phase !== "idle";
  const shownMult = multiplier;
  const progress = active ? progressOn(shownMult, viewMax) : 0;
  const cashedView = phase === "cashed" || phase === "revealing";
  const toneClass = crashed ? "is-crashed" : cashedView ? "is-cashed" : "";
  const curve = `M 0 100 Q ${(progress * 100 * 0.62).toFixed(2)} 100 ${(progress * 100).toFixed(2)} ${(100 - progress * 100).toFixed(2)}`;
  const areaPath = `${curve} L 100 100 Z`;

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
                cashedView ? "is-cashed" : "",
              ].join(" ")}
            >
              {formatMult(shownMult)}
            </strong>
          </div>

          <div className="crash-chart" aria-hidden="true">
            <div className="crash-minor-lines">
              {Array.from({ length: 9 }, (_, i) => (
                <span key={i} style={{ bottom: `${(i + 1) * 10}%` }} />
              ))}
            </div>
            {MILESTONES.map((milestone) => {
              const bottom = (Math.log(milestone) / Math.log(Math.max(2, viewMax))) * 100;
              const opacity = Math.max(0, Math.min(1, (104 - bottom) / 4));
              const reached = shownMult >= milestone;
              return (
                <div
                  key={milestone}
                  className={`crash-milestone ${reached ? "is-reached" : ""}`}
                  style={{ bottom: `${bottom}%`, opacity }}
                >
                  <span className="crash-milestone-line" />
                  <span className="crash-milestone-label">×{milestone}</span>
                </div>
              );
            })}
            <div className="crash-plot">
              <svg
                className="crash-chart-svg"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="crashArea" x1="0" y1="1" x2="0" y2="0">
                    <stop offset="0%" stopColor="currentColor" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {progress > 0 ? (
                  <>
                    <path d={areaPath} fill="url(#crashArea)" />
                    <path
                      d={curve}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  </>
                ) : null}
              </svg>
              <span
                className="crash-dot"
                style={{ left: `${progress * 100}%`, bottom: `${progress * 100}%` }}
              />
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
            <ActionButton
              onClick={start}
              disabled={phase === "revealing"}
              hint={`до ×${MAX_MULT} · RTP 98%`}
            >
              {phase === "idle" ? "Старт" : "Ещё раз"}
            </ActionButton>
          </div>
        )}
      </BetDock>
    </GameShell>
  );
}
