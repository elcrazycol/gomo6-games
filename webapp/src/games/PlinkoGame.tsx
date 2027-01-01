import { useEffect, useMemo, useRef, useState } from "react";
import {
  PLINKO_BUCKETS,
  PLINKO_RISKS,
  PLINKO_ROWS,
  generatePlinkoPath,
  pathBucket,
  plinkoMultiplier,
  plinkoPayout,
  rightsAfter,
  type PlinkoRisk,
} from "@engine/plinko/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { ActionButton, OutcomeBanner, Segmented, StakePicker } from "@/components/ui";
import { RTP } from "@/data/games";
import { formatMult, formatSigned, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

const VIEW_W = 360;
const VIEW_H = 300;
const CENTER_X = VIEW_W / 2;
const PITCH = 25;
const BUCKET_Y = 244;
const BUCKET_H = 34;
const BUCKET_W = 23;

interface BallPos {
  x: number;
  y: number;
}

function stepPosition(steps: number[], step: number): BallPos {
  const s = Math.max(0, Math.min(PLINKO_ROWS, step));
  const rights = rightsAfter(steps, s);
  return {
    x: CENTER_X + (rights - s / 2) * PITCH,
    y: 8 + s * 19.6,
  };
}

export function PlinkoGame({ onBack }: { onBack: () => void }) {
  const { beginRound, settleRound } = useGameStore();
  const guard = useAbandonGuard("plinko");
  const [stake, setStake] = useState(10);
  const [risk, setRisk] = useState<PlinkoRisk>("medium");
  const [phase, setPhase] = useState<"idle" | "dropping" | "done">("idle");
  const [steps, setSteps] = useState<number[]>([]);
  const [ballPos, setBallPos] = useState<BallPos>({ x: CENTER_X, y: 8 });
  const [bucket, setBucket] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<{ multiplier: number; payout: number; bucket: number } | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const riskPreset = useMemo(() => PLINKO_RISKS.find((item) => item.key === risk) ?? PLINKO_RISKS[1], [risk]);
  const multipliers = riskPreset.multipliers;
  const activeMultiplier = bucket !== null ? plinkoMultiplier(risk, bucket, RTP) : null;

  const play = () => {
    if (phase === "dropping") return;
    if (!beginRound(stake)) {
      setMessage("Не хватает дропсов — пополни демо-баланс.");
      return;
    }
    guard.markActive(stake);
    setMessage(null);
    setOutcome(null);
    setBucket(null);
    setPhase("dropping");
    const path = generatePlinkoPath();
    const finalBucket = pathBucket(path);
    const mult = plinkoMultiplier(risk, finalBucket, RTP);
    const payout = plinkoPayout(stake, risk, finalBucket, RTP);
    setSteps(path);
    setBallPos(stepPosition(path, 0));
    const started = performance.now();
    const duration = 1250;
    const frame = (now: number) => {
      const p = Math.min(1, (now - started) / duration);
      const eased = p;
      const floatStep = eased * PLINKO_ROWS;
      const low = Math.floor(floatStep);
      const high = Math.min(PLINKO_ROWS, low + 1);
      const mix = floatStep - low;
      const a = stepPosition(path, low);
      const b = stepPosition(path, high);
      setBallPos({ x: a.x + (b.x - a.x) * mix, y: a.y + (b.y - a.y) * mix });
      if (p < 1) {
        rafRef.current = requestAnimationFrame(frame);
        return;
      }
      rafRef.current = null;
      setBallPos(stepPosition(path, PLINKO_ROWS));
      setBucket(finalBucket);
      setPhase("done");
      setOutcome({ multiplier: mult, payout, bucket: finalBucket });
      setHistory((prev) => [mult, ...prev].slice(0, 8));
      guard.clearActive();
      settleRound("plinko", stake, payout, {
        multiplier: mult,
        detail: `корзина ${finalBucket + 1} · ${riskPreset.label.toLowerCase()} риск`,
      });
      haptic(mult >= 1 ? "success" : "error");
    };
    rafRef.current = requestAnimationFrame(frame);
  };

  const win = outcome ? outcome.payout > stake : false;

  return (
    <GameShell gameId="plinko" onBack={onBack}>
      <section className="stage stage-plinko">
        <div className="stage-meta">
          <span>12 рядов · 13 корзин</span>
          <span className="stage-meta-accent">{riskPreset.label} риск</span>
        </div>
        <div className="plinko-history">
          {history.length === 0 ? (
            <span className="muted-label">множители последних падений</span>
          ) : (
            history.map((item, index) => (
              <span key={`${item}-${index}`} className={`plinko-history-chip ${item >= 1 ? "is-good" : "is-low"}`}>
                {formatMult(item)}
              </span>
            ))
          )}
        </div>
        <div className="plinko-board">
          <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="plinko-svg" role="img" aria-label="Доска Плинко">
            {Array.from({ length: PLINKO_ROWS }, (_, row) =>
              Array.from({ length: row + 1 }, (_, peg) => (
                <circle
                  key={`${row}-${peg}`}
                  cx={CENTER_X + (peg - row / 2) * PITCH}
                  cy={14 + row * 18}
                  r={2.1}
                  fill="rgba(244,238,227,0.46)"
                />
              )),
            )}
            {Array.from({ length: PLINKO_BUCKETS }, (_, index) => {
              const mult = multipliers[index] ?? 0;
              const cx = CENTER_X + (index - PLINKO_ROWS / 2) * PITCH;
              const x = cx - BUCKET_W / 2;
              const isWinner = phase === "done" && bucket === index;
              const fill =
                mult >= 5 ? "#E7CA91" : mult >= 1 ? "#3A2E1E" : "#211C17";
              const text = mult >= 5 ? "#17120B" : mult >= 1 ? "#F4EEE3" : "#9C9385";
              const label = `${Math.round(mult * 100) / 100}×`;
              return (
                <g key={index} className={isWinner ? "plinko-bucket-win" : ""}>
                  <rect
                    x={x}
                    y={BUCKET_Y}
                    width={BUCKET_W}
                    height={BUCKET_H}
                    rx={4}
                    fill={fill}
                    stroke={isWinner ? "#F6DFAD" : "transparent"}
                    strokeWidth={isWinner ? 1.5 : 0}
                  />
                  <text
                    x={cx}
                    y={BUCKET_Y + BUCKET_H / 2 + 2.4}
                    textAnchor="middle"
                    fontSize={label.length > 4 ? 6 : 7}
                    fontWeight="700"
                    fill={text}
                  >
                    {label}
                  </text>
                </g>
              );
            })}
            {steps.length === PLINKO_ROWS ? (
              <>
                {(() => {
                  const currentStep = Math.max(0, Math.min(PLINKO_ROWS, Math.round((ballPos.y - 8) / 19.6)));
                  return Array.from({ length: currentStep }, (_, i) => {
                    const p = stepPosition(steps, i);
                    return <circle key={i} cx={p.x} cy={p.y} r={1.6} fill="#E7CA91" opacity={0.25} />;
                  });
                })()}
                <circle cx={ballPos.x} cy={ballPos.y} r={5.5} fill="#E7CA91" />
                <circle cx={ballPos.x} cy={ballPos.y} r={2.4} fill="#F6DFAD" />
              </>
            ) : null}
          </svg>
        </div>
        {outcome ? (
          <OutcomeBanner
            tone={win ? "win" : "lose"}
            title={
              win
                ? formatSignedDrops(outcome.payout - stake)
                : formatSignedDrops(outcome.payout - stake)
            }
            subtitle={`×${outcome.multiplier.toFixed(2)} · корзина ${outcome.bucket + 1} из 13`}
          />
        ) : activeMultiplier && phase === "dropping" ? (
          <div className="plinko-dropping">шарик в пути…</div>
        ) : null}
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        <Segmented
          value={risk}
          onChange={(value) => setRisk(value)}
          disabled={phase === "dropping"}
          options={PLINKO_RISKS.map((item) => ({
            value: item.key,
            label: (
              <>
                <span>{item.label}</span>
                <em>до ×{Math.max(...item.multipliers)}</em>
              </>
            ),
          }))}
        />
        <div className="dock-row">
          <StakePicker stake={stake} onChange={setStake} disabled={phase === "dropping"} />
          <ActionButton
            onClick={play}
            disabled={phase === "dropping"}
            hint={`риск ${riskPreset.label.toLowerCase()}`}
          >
            {phase === "dropping" ? "Шарик катится…" : phase === "done" ? "Ещё раз" : "Уронить шарик"}
          </ActionButton>
        </div>
      </BetDock>
    </GameShell>
  );
}
