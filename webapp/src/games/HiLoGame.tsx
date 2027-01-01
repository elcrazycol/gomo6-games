import { useEffect, useRef, useState } from "react";
import { createShoe, type Card } from "@engine/deck";
import {
  getHiLoOdds,
  resolveHiLoGuess,
  type HiLoChoice,
} from "@engine/hilo/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { CardFace } from "@/components/CardFace";
import { ActionButton, OutcomeBanner, StakePicker } from "@/components/ui";
import { RTP } from "@/data/games";
import { formatMult, formatSigned, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

interface HiLoOutcome {
  tone: "win" | "lose" | "neutral";
  title: string;
  subtitle: string;
}

export function HiLoGame({ onBack }: { onBack: () => void }) {
  const { beginRound, settleRound } = useGameStore();
  const guard = useAbandonGuard("hilo");
  const [stake, setStake] = useState(10);
  const [phase, setPhase] = useState<"idle" | "playing" | "done">("idle");
  const [current, setCurrent] = useState<Card | null>(null);
  const [previous, setPrevious] = useState<Card | null>(null);
  const [multiplier, setMultiplier] = useState(1);
  const [streak, setStreak] = useState(0);
  const [outcome, setOutcome] = useState<HiLoOutcome | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const shoeRef = useRef<Card[]>([]);

  useEffect(() => {
    shoeRef.current = [];
  }, []);

  const draw = (): Card => {
    if (shoeRef.current.length === 0) shoeRef.current = createShoe(6);
    return shoeRef.current.pop() as Card;
  };

  const start = () => {
    if (!beginRound(stake)) {
      setMessage("Не хватает дропсов — пополни демо-баланс.");
      return;
    }
    guard.markActive(stake);
    setMessage(null);
    shoeRef.current = createShoe(6);
    const first = draw();
    setCurrent(first);
    setPrevious(null);
    setMultiplier(1);
    setStreak(0);
    setOutcome(null);
    setPhase("playing");
    haptic("tap");
  };

  const odds = current ? getHiLoOdds(shoeRef.current, current, RTP) : null;

  const guess = (choice: HiLoChoice) => {
    if (phase !== "playing" || !current || !odds) return;
    const option = odds[choice];
    if (!option) return;
    const next = draw();
    const result = resolveHiLoGuess(choice, current, next);
    setPrevious(current);
    setCurrent(next);
    if (result === "win") {
      const nextMultiplier = multiplier * option.multiplier;
      const nextStreak = streak + 1;
      setMultiplier(nextMultiplier);
      setStreak(nextStreak);
      setOutcome({
        tone: "win",
        title: `Угадал · ×${nextMultiplier.toFixed(2)}`,
        subtitle: `стрик ${nextStreak} · можно забрать ${Math.floor(stake * nextMultiplier)}`,
      });
      haptic("success");
    } else {
      setPhase("done");
      setOutcome({
        tone: "lose",
        title: result === "tie" ? "Та же карта" : "Не угадал",
        subtitle: `ставка ${stake} сгорела`,
      });
      guard.clearActive();
      settleRound("hilo", stake, 0, {
        detail: result === "tie" ? "равная карта" : "неверная догадка",
      });
      haptic("error");
    }
  };

  const cashout = () => {
    if (phase !== "playing" || streak <= 0) return;
    const payout = Math.floor(stake * multiplier + 1e-9);
    setPhase("done");
    setOutcome({
      tone: "win",
      title: formatSignedDrops(payout - stake),
      subtitle: `забрано ×${multiplier.toFixed(2)} после ${streak} ${streak === 1 ? "шага" : "шагов"}`,
    });
    guard.clearActive();
    settleRound("hilo", stake, payout, {
      multiplier,
      detail: `${streak} ${streak === 1 ? "верная догадка" : "верных догадок"}`,
    });
    haptic("success");
  };

  const payoutPreview = Math.floor(stake * multiplier + 1e-9);

  return (
    <GameShell gameId="hilo" onBack={onBack}>
      <section className="stage stage-hilo">
        <div className="stage-meta">
          <span>колода 6 × 52</span>
          <span className="stage-meta-accent">
            {streak > 0 ? `${streak} в ряд · ${formatMult(multiplier)}` : "выше или ниже"}
          </span>
        </div>
        <div className="hilo-cards">
          {previous ? (
            <div className="hilo-side-card">
              <CardFace card={previous} small dim />
              <span>было</span>
            </div>
          ) : (
            <div className="hilo-side-card is-empty">
              <span className="hilo-placeholder" />
              <span>старт</span>
            </div>
          )}
          <div className="hilo-current-card">
            {current ? <CardFace card={current} /> : <CardFace faceDown />}
          </div>
          <div className="hilo-side-card">
            <CardFace faceDown small dim />
            <span>дальше</span>
          </div>
        </div>
        {odds && phase === "playing" ? (
          <div className="hilo-odds">
            <span>
              выше: <b>{odds.higher ? `×${odds.higher.multiplier.toFixed(2)}` : "—"}</b>
            </span>
            <span>
              ниже: <b>{odds.lower ? `×${odds.lower.multiplier.toFixed(2)}` : "—"}</b>
            </span>
          </div>
        ) : null}
        {outcome ? (
          <OutcomeBanner tone={outcome.tone} title={outcome.title} subtitle={outcome.subtitle} />
        ) : null}
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        {phase === "playing" && odds ? (
          <>
            <div className="hilo-actions">
              <ActionButton
                variant="secondary"
                disabled={!odds.lower}
                hint={odds.lower ? `шанс ${(odds.lower.chance * 100).toFixed(0)}%` : "некуда ниже"}
                onClick={() => guess("lower")}
              >
                Ниже
              </ActionButton>
              <ActionButton
                disabled={!odds.higher}
                hint={odds.higher ? `шанс ${(odds.higher.chance * 100).toFixed(0)}%` : "некуда выше"}
                onClick={() => guess("higher")}
              >
                Выше
              </ActionButton>
            </div>
            {streak > 0 ? (
              <ActionButton variant="quiet" onClick={cashout} hint={`множитель ${formatMult(multiplier)}`}>
                Забрать {payoutPreview}
              </ActionButton>
            ) : null}
          </>
        ) : (
          <div className="dock-row">
            <StakePicker stake={stake} onChange={setStake} />
            <ActionButton onClick={start} hint={`ставка ${stake} · 6 колод`}>
              {phase === "done" ? "Ещё раз" : "Раздать"}
            </ActionButton>
          </div>
        )}
      </BetDock>
    </GameShell>
  );
}
