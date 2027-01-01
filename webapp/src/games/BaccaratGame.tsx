import { useEffect, useRef, useState } from "react";
import {
  createShoe,
  dealBaccarat,
  settleBaccarat,
  type BaccaratBet,
  type BaccaratRound,
  type BaccaratSettlement,
} from "@engine/baccarat/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { CardFace } from "@/components/CardFace";
import { ActionButton, OutcomeBanner, StakePicker } from "@/components/ui";
import { formatSigned } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";

const BET_OPTIONS: Array<{ value: BaccaratBet; title: string; hint: string }> = [
  { value: "player", title: "Игрок", hint: "×2" },
  { value: "banker", title: "Банкир", hint: "×1.95" },
  { value: "tie", title: "Ничья", hint: "×9" },
];

export function BaccaratGame({ onBack }: { onBack: () => void }) {
  const { beginRound, settleRound } = useGameStore();
  const [stake, setStake] = useState(10);
  const [bet, setBet] = useState<BaccaratBet>("player");
  const [phase, setPhase] = useState<"idle" | "done">("idle");
  const [round, setRound] = useState<BaccaratRound | null>(null);
  const [outcome, setOutcome] = useState<BaccaratSettlement | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const shoeRef = useRef<ReturnType<typeof createShoe>>([]);

  useEffect(() => {
    shoeRef.current = [];
  }, []);

  const deal = () => {
    if (!beginRound(stake)) {
      setMessage("Не хватает дропсов — пополни демо-баланс.");
      return;
    }
    setMessage(null);
    if (shoeRef.current.length < 12) shoeRef.current = createShoe(8);
    const nextRound = dealBaccarat(shoeRef.current);
    const settlement = settleBaccarat(bet, nextRound.result, stake);
    setRound(nextRound);
    setOutcome(settlement);
    setPhase("done");
    settleRound("baccarat", stake, settlement.payout, {
      multiplier: settlement.payout > 0 ? settlement.payout / stake : 0,
      detail: `ставка на ${BET_OPTIONS.find((item) => item.value === bet)?.title.toLowerCase() ?? bet}`,
    });
    haptic(settlement.profit > 0 ? "success" : settlement.profit < 0 ? "error" : "select");
  };

  const resultLabel = round
    ? round.result === "player"
      ? "Победа Игрока"
      : round.result === "banker"
        ? "Победа Банкира"
        : "Ничья"
    : "";

  const renderHand = (label: string, cards: BaccaratRound["player"], total: number, tone: string) => (
    <div className={`bac-hand ${tone}`}>
      <div className="bac-hand-head">
        <span>{label}</span>
        <strong>{cards.length ? total : "—"}</strong>
      </div>
      <div className="bac-cards">
        {cards.length === 0 ? (
          <div className="playing-card is-empty" />
        ) : (
          cards.map((card, index) => (
            <CardFace key={`${card.rank}-${card.suit}-${index}`} card={card} small />
          ))
        )}
      </div>
    </div>
  );

  return (
    <GameShell gameId="baccarat" onBack={onBack}>
      <section className="stage stage-baccarat">
        <div className="stage-meta">
          <span>8 колод · Punto Banco</span>
          <span className="stage-meta-accent">
            {round ? resultLabel : "выбери исход"}
          </span>
        </div>
        {renderHand("банкир", round?.banker ?? [], round?.bankerTotal ?? 0, "is-banker")}
        <div className="bac-center">
          <span>BACCARAT</span>
        </div>
        {renderHand("игрок", round?.player ?? [], round?.playerTotal ?? 0, "is-player")}
        {outcome ? (
          <OutcomeBanner
            compact
            tone={outcome.profit > 0 ? "win" : outcome.profit < 0 ? "lose" : "neutral"}
            title={
              outcome.profit === 0
                ? "Возврат ставки"
                : `${outcome.profit > 0 ? "+" : "−"}${Math.abs(outcome.profit)} дропсов`
            }
            subtitle={`${resultLabel}${round?.natural ? " · натурал" : ""}`}
          />
        ) : (
          <p className="stage-hint">
            Игрок платит 1:1, Банкир 0.95:1, Ничья 8:1. При ничьей ставки на Игрока и Банкира возвращаются.
          </p>
        )}
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        <div className="bet-choices">
          {BET_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`bet-choice ${bet === option.value ? "is-active" : ""}`}
              onClick={() => {
                haptic("select");
                setBet(option.value);
              }}
            >
              <span>{option.title}</span>
              <em>{option.hint}</em>
            </button>
          ))}
        </div>
        <div className="dock-row">
          <StakePicker stake={stake} onChange={setStake} />
          <ActionButton onClick={deal} hint={`ставка ${stake} · ${BET_OPTIONS.find((item) => item.value === bet)?.title.toLowerCase()}`}>
            {phase === "done" ? "Ещё раз" : "Раздать"}
          </ActionButton>
        </div>
      </BetDock>
    </GameShell>
  );
}
