import { useState } from "react";
import type {
  BaccaratBet,
  BaccaratRound,
  BaccaratSettlement,
} from "@engine/baccarat/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { CardFace } from "@/components/CardFace";
import { ActionButton, OutcomeBanner, StakePicker } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";

const BET_OPTIONS: Array<{ value: BaccaratBet; title: string; hint: string }> = [
  { value: "player", title: "Игрок", hint: "×2" },
  { value: "banker", title: "Банкир", hint: "×1.95" },
  { value: "tie", title: "Ничья", hint: "×9" },
];

export function BaccaratGame({ onBack }: { onBack: () => void }) {
  const { refresh } = useGameStore();
  const [stake, setStake] = useState(10);
  const [bet, setBet] = useState<BaccaratBet>("player");
  const [phase, setPhase] = useState<"idle" | "done">("idle");
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState<BaccaratRound | null>(null);
  const [outcome, setOutcome] = useState<BaccaratSettlement | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const deal = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{
        round: BaccaratRound;
        outcome: BaccaratSettlement;
        balance: number;
      }>("/baccarat/deal", { stake, bet });
      setRound(res.round);
      setOutcome(res.outcome);
      setPhase("done");
      void refresh();
      haptic(res.outcome.profit > 0 ? "success" : res.outcome.profit < 0 ? "error" : "select");
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const resultLabel = round
    ? round.result === "player"
      ? "Победа Игрока"
      : round.result === "banker"
        ? "Победа Банкира"
        : "Ничья"
    : "";

  const renderHand = (
    label: string,
    cards: BaccaratRound["player"],
    total: number,
    role: "banker" | "player",
  ) => (
    <div className={`bac-hand bac-hand-${role}`}>
      <div className="bac-hand-head">
        <span>{label}</span>
        <strong>{cards.length ? total : ""}</strong>
      </div>
      <div className="bac-cards">
        {cards.length === 0 ? (
          <>
            <CardFace faceDown />
            <CardFace faceDown />
          </>
        ) : (
          cards.map((card, index) => (
            <CardFace key={`${card.rank}-${card.suit}-${index}`} card={card} />
          ))
        )}
      </div>
    </div>
  );

  return (
    <GameShell gameId="baccarat" onBack={onBack}>
      <section className="stage stage-baccarat">
        {renderHand("банкир", round?.banker ?? [], round?.bankerTotal ?? 0, "banker")}

        {outcome ? (
          <OutcomeBanner
            compact
            tone={outcome.profit > 0 ? "win" : outcome.profit < 0 ? "lose" : "neutral"}
            title={
              outcome.profit === 0
                ? "Возврат ставки"
                : formatSignedDrops(outcome.profit)
            }
            subtitle={`${resultLabel}${round?.natural ? " · натурал" : ""}`}
          />
        ) : null}

        {renderHand("игрок", round?.player ?? [], round?.playerTotal ?? 0, "player")}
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
          <ActionButton
            onClick={() => void deal()}
            disabled={busy}
            hint={`ставка ${stake} · ${BET_OPTIONS.find((item) => item.value === bet)?.title.toLowerCase()}`}
          >
            {busy ? "Раздаём…" : phase === "done" ? "Ещё раз" : "Раздать"}
          </ActionButton>
        </div>
      </BetDock>
    </GameShell>
  );
}
