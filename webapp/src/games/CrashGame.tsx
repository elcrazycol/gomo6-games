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
import { formatDrops, formatMult, formatSigned, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

type Phase = "idle" | "flying" | "crashed" | "cashed";

interface CrashOutcome {
  win: boolean;
  payout: number;
  multiplier: number;
}

const MAX_MULT = 250;

function progressFor(multiplier: number): number {
  return Math.max(0, Math.min(1, Math.log(Math.max(1, multiplier)) / Math.log(20)));
}

function pointAt(progress: number, w: number, h: number): { x: number; y: number } {
  const p = Math.max(0, Math.min(1, progress));
  return { x: w * 0.08 + p * w * 0.82, y: h * 0.84 - Math.pow(p, 0.82) * h * 0.68 };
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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef({ width: 640, height: 300, dpr: 1 });
  const rafRef = useRef<number | null>(null);
  const crashPointRef = useRef<number>(1.96);
  const startedAtRef = useRef<number>(0);
  const stateRef = useRef({ multiplier: 1, crashed: false, active: false });

  const paint = useCallback((mult: number, crashed: boolean, active: boolean) => {
    stateRef.current = { multiplier: mult, crashed, active };
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { width, height, dpr } = sizeRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // stars
    for (let i = 0; i < 68; i++) {
      const x = ((i * 137.5) % 100) / 100 * width;
      const y = ((i * 71.3) % 100) / 100 * height;
      const r = i % 8 === 0 ? 1.5 : 1;
      ctx.globalAlpha = 0.14 + ((i * 17) % 40) / 100;
      ctx.fillStyle = "#dce8f5";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // grid
    ctx.strokeStyle = "rgba(124, 215, 255, 0.07)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const y = (height / 6) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    for (let i = 1; i < 8; i++) {
      const x = (width / 8) * i;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    const shownMult = active || crashed ? mult : 1;
    const progress = active || crashed ? progressFor(shownMult) : 0;
    const end = pointAt(progress, width, height);

    if (progress > 0) {
      const steps = Math.max(2, Math.floor(progress * 55));
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const p = pointAt((progress * i) / steps, width, height);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      const grad = ctx.createLinearGradient(width * 0.08, 0, end.x, 0);
      if (crashed) {
        grad.addColorStop(0, "rgba(255, 92, 53, 0.08)");
        grad.addColorStop(1, "rgba(255, 92, 53, 0.95)");
      } else {
        grad.addColorStop(0, "rgba(217, 242, 107, 0.08)");
        grad.addColorStop(1, "rgba(217, 242, 107, 0.95)");
      }
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.stroke();

      for (let i = 4; i <= steps; i += 8) {
        const p = pointAt((progress * i) / steps, width, height);
        ctx.fillStyle = crashed ? "rgba(255, 138, 76, 0.5)" : "rgba(217, 242, 107, 0.45)";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (crashed) {
      // burst
      for (let i = 0; i < 12; i++) {
        const a = (Math.PI * 2 * i) / 12;
        const len = i % 2 === 0 ? 30 : 17;
        ctx.strokeStyle = "#ff8a4c";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(end.x + Math.cos(a) * 8, end.y + Math.sin(a) * 8);
        ctx.lineTo(end.x + Math.cos(a) * len, end.y + Math.sin(a) * len);
        ctx.stroke();
      }
      ctx.fillStyle = "#ff5c35";
      ctx.beginPath();
      ctx.arc(end.x, end.y, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffd36b";
      ctx.beginPath();
      ctx.arc(end.x, end.y, 8, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    const pos = pointAt(progress, width, height);
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(-Math.PI / 4.2);
    if (active) {
      const flame = ctx.createLinearGradient(-12, 0, -38, 0);
      flame.addColorStop(0, "#ffd36b");
      flame.addColorStop(1, "rgba(255, 92, 53, 0)");
      ctx.fillStyle = flame;
      ctx.beginPath();
      ctx.moveTo(-12, -5);
      ctx.lineTo(-38 - Math.sin(performance.now() / 28) * 5, 0);
      ctx.lineTo(-12, 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = active ? "#f2efe7" : "rgba(242, 239, 231, 0.4)";
    ctx.beginPath();
    ctx.moveTo(19, 0);
    ctx.lineTo(-9, -8);
    ctx.lineTo(-13, 0);
    ctx.lineTo(-9, 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#ff5c35";
    ctx.beginPath();
    ctx.moveTo(-5, -8);
    ctx.lineTo(-16, -17);
    ctx.lineTo(-10, -4);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-5, 8);
    ctx.lineTo(-16, 17);
    ctx.lineTo(-10, 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#06130f";
    ctx.beginPath();
    ctx.arc(4, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      sizeRef.current = { width, height, dpr };
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const s = stateRef.current;
      paint(s.multiplier, s.crashed, s.active);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [paint]);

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
      paint(cp, true, false);
      haptic("error");
    },
    [paint, settleRound],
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
    paint(1, false, true);
    haptic("tap");

    const loop = (now: number) => {
      const elapsed = now - started;
      if (elapsed >= crashTimeMs(cp)) {
        finishCrash(cp, stake);
        return;
      }
      const mult = crashMultiplierAt(elapsed);
      setMultiplier(mult);
      paint(mult, false, true);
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
    paint(mult, false, false);
    haptic("success");
  };

  const livePayout = crashPayout(stake, Math.max(1, multiplier));
  const flying = phase === "flying";
  const statusLabel =
    phase === "idle"
      ? "готов к взлёту"
      : flying
        ? "множитель растёт"
        : phase === "crashed"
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
        <div className="crash-canvas-wrap">
          <canvas ref={canvasRef} className="crash-canvas" />
          <div className="crash-hud">
            <span className="crash-status">{statusLabel}</span>
            <strong
              className={[
                "crash-multiplier",
                phase === "crashed" ? "is-crashed" : "",
                phase === "cashed" ? "is-cashed" : "",
              ].join(" ")}
            >
              {formatMult(phase === "crashed" && outcome ? outcome.multiplier : multiplier)}
            </strong>
          </div>
        </div>
        {outcome ? (
          <OutcomeBanner
            tone={outcome.win ? "win" : "lose"}
            title={
              outcome.win
                ? formatSignedDrops(outcome.payout - stake)
                : formatSignedDrops(-stake)
            }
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
