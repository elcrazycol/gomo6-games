import { useEffect, useMemo, useRef, useState } from "react";
import {
  getDiceOdds,
  resolveDiceChoice,
  rollDice,
  settleDice,
  type DiceChoice,
  type DiceSettlement,
} from "@engine/dice/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { ActionButton, OutcomeBanner, Segmented, StakePicker } from "@/components/ui";
import { RTP } from "@/data/games";
import { formatMult, formatSigned, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

const DOTS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

function Die({ value, rolling, tilt }: { value: number; rolling: boolean; tilt: "left" | "right" }) {
  const dots = DOTS[value] ?? [];
  return (
    <div className={`die-wrap is-${tilt} ${rolling ? "is-rolling" : ""}`}>
      <div className="die" aria-label={`Кубик ${value}`}>
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} className={`die-dot ${dots.includes(i) ? "is-on" : ""}`} />
        ))}
      </div>
    </div>
  );
}

export function DiceGame({ onBack }: { onBack: () => void }) {
  const { beginRound, settleRound } = useGameStore();
  const guard = useAbandonGuard("dice");
  const odds = useMemo(() => getDiceOdds(RTP), []);
  const [stake, setStake] = useState(10);
  const [choice, setChoice] = useState<DiceChoice>("low");
  const [phase, setPhase] = useState<"idle" | "rolling" | "done">("idle");
  const [dice, setDice] = useState<[number, number]>([3, 4]);
  const [outcome, setOutcome] = useState<DiceSettlement | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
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
    let ticks = 0;
    timerRef.current = window.setInterval(() => {
      ticks++;
      const [a, b] = rollDice();
      setDice([a, b]);
      if (ticks >= 8) {
        if (timerRef.current !== null) window.clearInterval(timerRef.current);
        timerRef.current = null;
        const finalDice = rollDice();
        setDice(finalDice);
        const settlement = settleDice(choice, finalDice, stake, RTP);
        guard.clearActive();
        settleRound("dice", stake, settlement.payout, {
          multiplier: settlement.multiplier,
          detail: `${finalDice[0]} + ${finalDice[1]} = ${settlement.sum}`,
        });
        setOutcome(settlement);
        setPhase("done");
        haptic(settlement.won ? "success" : "error");
      }
    }, 55);
  };

  const option = odds[choice];
  const payoutPreview = Math.floor(stake * option.multiplier + 1e-9);
  const won = outcome?.won;
  const activeChoiceLabel =
    choice === "low" ? "меньше 7" : choice === "seven" ? "ровно 7" : "больше 7";
  const choiceWin = outcome ? resolveDiceChoice(choice, outcome.sum) : false;

  return (
    <GameShell gameId="dice" onBack={onBack}>
      <section className="stage stage-dice">
        <div className="stage-meta">
          <span>2 кубика · сумма 2–12</span>
          <span className="stage-meta-accent">×{option.multiplier.toFixed(2)}</span>
        </div>
        <div className="dice-table">
          <Die value={dice[0]} rolling={phase === "rolling"} tilt="left" />
          <Die value={dice[1]} rolling={phase === "rolling"} tilt="right" />
        </div>
        <div className="dice-sum">
          {phase === "rolling" ? (
            <span className="muted-label">бросаем…</span>
          ) : phase === "done" && outcome ? (
            <>
              <span className="sum-number">{outcome.sum}</span>
              <span className="sum-caption">
                {choiceWin ? `ставка на «${activeChoiceLabel}» зашла` : `было «${activeChoiceLabel}»`}
              </span>
            </>
          ) : (
            <span className="muted-label">сумма двух кубиков</span>
          )}
        </div>
        {outcome ? (
          <OutcomeBanner
            tone={won ? "win" : "lose"}
            title={won ? formatSignedDrops(outcome.profit) : formatSignedDrops(outcome.profit)}
            subtitle={won ? `выплата ${formatMult(outcome.multiplier)}` : "в следующий раз зайдёт"}
          />
        ) : null}
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        <Segmented
          value={choice}
          onChange={setChoice}
          disabled={phase === "rolling"}
          options={[
            { value: "low", label: <><span>Меньше 7</span><em>×{odds.low.multiplier.toFixed(2)}</em></> },
            { value: "seven", label: <><span>Ровно 7</span><em>×{odds.seven.multiplier.toFixed(2)}</em></> },
            { value: "high", label: <><span>Больше 7</span><em>×{odds.high.multiplier.toFixed(2)}</em></> },
          ]}
        />
        <div className="dock-row">
          <StakePicker stake={stake} onChange={setStake} disabled={phase === "rolling"} />
          <ActionButton
            onClick={play}
            disabled={phase === "rolling"}
            hint={`на кону ${payoutPreview}`}
          >
            {phase === "rolling" ? "Бросаем…" : phase === "done" ? "Ещё раз" : "Бросок"}
          </ActionButton>
        </div>
      </BetDock>
    </GameShell>
  );
}
