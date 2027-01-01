import { useEffect, useMemo, useRef, useState } from "react";
import {
  PLINKO_BUCKETS,
  PLINKO_RISKS,
  PLINKO_ROWS,
  rightsAfter,
  type PlinkoRisk,
} from "@engine/plinko/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { ActionButton, OutcomeBanner, Segmented, StakePicker } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { formatMult, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";

const VIEW_W = 360;
const VIEW_H = 300;
const CENTER_X = VIEW_W / 2;
const PITCH = 25;
const BUCKET_Y = 244;
const BUCKET_H = 34;
const BUCKET_W = 23;
const BALL_COUNTS = [1, 5, 10, 25, 50] as const;
type BallCount = (typeof BALL_COUNTS)[number];
const DROP_DURATION = 1250;
const DROP_SPREAD = 320;

interface BallPos {
  x: number;
  y: number;
}

interface ActiveBall {
  id: number;
  path: number[];
  bucket: number;
  mult: number;
  payout: number;
  delay: number;
  landed: boolean;
  x: number;
  y: number;
}

interface PlinkoOutcome {
  totalStake: number;
  payout: number;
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
  const { refresh } = useGameStore();
  const [stake, setStake] = useState(10);
  const [risk, setRisk] = useState<PlinkoRisk>("medium");
  const [ballCount, setBallCount] = useState<BallCount>(1);
  const [phase, setPhase] = useState<"idle" | "dropping" | "done">("idle");
  const [balls, setBalls] = useState<ActiveBall[]>([]);
  const [outcome, setOutcome] = useState<PlinkoOutcome | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const idRef = useRef(1);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const riskPreset = useMemo(
    () => PLINKO_RISKS.find((item) => item.key === risk) ?? PLINKO_RISKS[1],
    [risk],
  );
  const multipliers = riskPreset.multipliers;

  const play = async () => {
    if (phase === "dropping") return;
    const previousPhase = phase;
    setMessage(null);
    setOutcome(null);
    setPhase("dropping");
    let res: {
      balls: Array<{ path: number[]; bucket: number; mult: number; payout: number }>;
      totalStake: number;
      totalPayout: number;
      balance: number;
    };
    try {
      res = await api("/plinko/drop", { stake, risk, count: ballCount });
    } catch (err) {
      setMessage(errorMessage(err));
      setPhase(previousPhase);
      return;
    }
    void refresh();
    const count = res.balls.length;
    const prepared: ActiveBall[] = res.balls.map((ball, index) => {
      const start = stepPosition(ball.path, 0);
      return {
        id: idRef.current++,
        path: ball.path,
        bucket: ball.bucket,
        mult: ball.mult,
        payout: ball.payout,
        delay: count > 1 ? (index / count) * DROP_SPREAD : 0,
        landed: false,
        x: start.x,
        y: start.y,
      };
    });
    const totalStake = res.totalStake;
    const totalPayout = res.totalPayout;
    setBalls(prepared);

    const started = performance.now();
    const frame = (now: number) => {
      let anyFlying = false;
      const next = prepared.map((ball) => {
        const p = Math.max(0, Math.min(1, (now - started - ball.delay) / DROP_DURATION));
        if (p < 1) anyFlying = true;
        const floatStep = p * PLINKO_ROWS;
        const low = Math.floor(floatStep);
        const high = Math.min(PLINKO_ROWS, low + 1);
        const mix = floatStep - low;
        const a = stepPosition(ball.path, low);
        const b = stepPosition(ball.path, high);
        return {
          ...ball,
          x: a.x + (b.x - a.x) * mix,
          y: a.y + (b.y - a.y) * mix,
          landed: p >= 1,
        };
      });
      setBalls(next);
      if (anyFlying) {
        rafRef.current = requestAnimationFrame(frame);
        return;
      }
      rafRef.current = null;
      setPhase("done");
      setOutcome({ totalStake, payout: totalPayout });
      const mults = prepared.map((ball) => ball.mult);
      setHistory((prev) => [...mults, ...prev].slice(0, 8));
      haptic(totalPayout >= totalStake ? "success" : "error");
    };
    rafRef.current = requestAnimationFrame(frame);
  };

  const hitBuckets = new Set(phase === "done" ? balls.map((ball) => ball.bucket) : []);

  return (
    <GameShell gameId="plinko" onBack={onBack}>
      <section className="stage stage-plinko">
        {history.length > 0 ? (
          <div className="plinko-history">
            {history.map((item, index) => (
              <span key={`${item}-${index}`} className={`plinko-history-chip ${item >= 1 ? "is-good" : "is-low"}`}>
                {formatMult(item)}
              </span>
            ))}
          </div>
        ) : null}
        <div className="plinko-board">
          <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="plinko-svg" role="img" aria-label="Доска Плинко">
            {Array.from({ length: PLINKO_ROWS }, (_, row) =>
              Array.from({ length: row + 1 }, (_, peg) => (
                <circle
                  key={`${row}-${peg}`}
                  cx={CENTER_X + (peg - row / 2) * PITCH}
                  cy={14 + row * 18}
                  r={3}
                  fill="rgba(29,29,31,0.32)"
                />
              )),
            )}
            {Array.from({ length: PLINKO_BUCKETS }, (_, index) => {
              const mult = multipliers[index] ?? 0;
              const cx = CENTER_X + (index - PLINKO_ROWS / 2) * PITCH;
              const x = cx - BUCKET_W / 2;
              const isHit = hitBuckets.has(index);
              const fill = mult >= 5 ? "#0071E3" : mult >= 1 ? "#E8F1FF" : "#F2F2F5";
              const text = mult >= 5 ? "#FFFFFF" : mult >= 1 ? "#0071E3" : "#8E8E93";
              const label = `${Math.round(mult * 100) / 100}×`;
              return (
                <g key={index} className={isHit ? "plinko-bucket-win" : ""}>
                  <rect
                    x={x}
                    y={BUCKET_Y}
                    width={BUCKET_W}
                    height={BUCKET_H}
                    rx={4}
                    fill={fill}
                    stroke={isHit ? "#1D1D1F" : "transparent"}
                    strokeWidth={isHit ? 1.5 : 0}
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
            {balls.filter((ball) => !ball.landed).map((ball) => (
              <g key={ball.id}>
                <circle cx={ball.x} cy={ball.y} r={5.8} fill="#0071E3" />
                <circle cx={ball.x - 1.7} cy={ball.y - 1.8} r={1.7} fill="#FFFFFF" opacity={0.88} />
              </g>
            ))}
          </svg>
        </div>
        {outcome ? (
          <OutcomeBanner
            tone={
              outcome.payout > outcome.totalStake
                ? "win"
                : outcome.payout < outcome.totalStake
                  ? "lose"
                  : "neutral"
            }
            title={formatSignedDrops(outcome.payout - outcome.totalStake)}
            subtitle={`${ballCount} · ${riskPreset.label.toLowerCase()} риск`}
          />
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
        <Segmented
          value={String(ballCount)}
          onChange={(value) => setBallCount(Number(value) as BallCount)}
          disabled={phase === "dropping"}
          options={BALL_COUNTS.map((count) => ({
            value: String(count),
            label: (
              <>
                <span>{count}</span>
                <em>{count === 1 ? "шарик" : "шариков"}</em>
              </>
            ),
          }))}
        />
        <div className="dock-row">
          <StakePicker stake={stake} onChange={setStake} disabled={phase === "dropping"} />
          <ActionButton
            onClick={() => void play()}
            disabled={phase === "dropping"}
            hint={`риск ${riskPreset.label.toLowerCase()}`}
          >
            {phase === "dropping"
              ? "Летят…"
              : phase === "done"
                ? "Ещё раз"
                : ballCount === 1
                  ? "Уронить шарик"
                  : `Уронить ${ballCount}`}
          </ActionButton>
        </div>
      </BetDock>
    </GameShell>
  );
}
