import { useState } from "react";
import type { Card } from "@engine/deck";
import {
  evaluatePokerHand,
  type PokerCategory,
  type PokerSettlement,
} from "@engine/poker/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { CardFace } from "@/components/CardFace";
import { ActionButton, OutcomeBanner, StakePicker } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { formatSigned } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

const CATEGORY_RU: Record<PokerCategory, string> = {
  high_card: "Старшая карта",
  pair: "Пара",
  two_pair: "Две пары",
  three_of_a_kind: "Сет",
  straight: "Стрит",
  flush: "Флеш",
  full_house: "Фулл-хаус",
  four_of_a_kind: "Каре",
  straight_flush: "Стрит-флеш",
  royal_flush: "Роял-флеш",
};

export function PokerGame({ onBack }: { onBack: () => void }) {
  const { refresh } = useGameStore();
  const guard = useAbandonGuard("poker");
  const [stake, setStake] = useState(10);
  const [phase, setPhase] = useState<"idle" | "holding" | "done">("idle");
  const [roundId, setRoundId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [player, setPlayer] = useState<Card[]>([]);
  const [dealer, setDealer] = useState<Card[]>([]);
  const [dealerUp, setDealerUp] = useState<Card | null>(null);
  const [holds, setHolds] = useState<boolean[]>([false, false, false, false, false]);
  const [outcome, setOutcome] = useState<PokerSettlement | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const deal = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{
        roundId: string;
        player: Card[];
        dealerUp: Card;
        balance: number;
      }>("/poker/deal", { stake });
      setRoundId(res.roundId);
      guard.markActive(res.roundId);
      setPlayer(res.player);
      setDealerUp(res.dealerUp);
      setDealer([]);
      setOutcome(null);
      setHolds([false, false, false, false, false]);
      setPhase("holding");
      void refresh();
      haptic("tap");
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleHold = (index: number) => {
    if (phase !== "holding" || busy) return;
    haptic("select");
    setHolds((prev) => prev.map((value, i) => (i === index ? !value : value)));
  };

  const draw = async () => {
    if (phase !== "holding" || !roundId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{
        player: Card[];
        dealer: Card[];
        outcome: PokerSettlement;
        balance: number;
      }>("/poker/draw", { roundId, holds });
      setPlayer(res.player);
      setDealer(res.dealer);
      setOutcome(res.outcome);
      setPhase("done");
      guard.clearActive();
      void refresh();
      haptic(res.outcome.result === "win" ? "success" : res.outcome.result === "lose" ? "error" : "select");
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const playerHand = player.length === 5 ? evaluatePokerHand(player) : null;
  const dealerHand = dealer.length === 5 ? evaluatePokerHand(dealer) : null;

  return (
    <GameShell gameId="poker" onBack={onBack}>
      <section className="stage stage-poker">
        <div className="poker-hand poker-hand-dealer">
          <div className="poker-hand-head">
            <span>дилер</span>
            <strong>
              {phase === "done" && dealerHand ? CATEGORY_RU[dealerHand.category] : ""}
            </strong>
          </div>
          <div className="poker-cards">
            {dealer.length === 5 ? (
              dealer.map((card, index) => (
                <CardFace key={`${card.rank}-${card.suit}-d-${index}`} card={card} />
              ))
            ) : dealerUp ? (
              <>
                <CardFace card={dealerUp} />
                {Array.from({ length: 4 }, (_, index) => (
                  <CardFace key={`hidden-${index}`} faceDown />
                ))}
              </>
            ) : (
              Array.from({ length: 5 }, (_, index) => <CardFace key={index} faceDown />)
            )}
          </div>
        </div>

        {outcome ? (
          <OutcomeBanner
            compact
            tone={outcome.profit > 0 ? "win" : outcome.profit < 0 ? "lose" : "neutral"}
            title={
              outcome.result === "push"
                ? "Ничья · возврат"
                : outcome.result === "win"
                  ? `Победа · ${formatSigned(outcome.profit)}`
                  : `Дилер сильнее · ${formatSigned(outcome.profit)}`
            }
            subtitle={`${CATEGORY_RU[outcome.playerHand.category]} против ${CATEGORY_RU[outcome.dealerHand.category]}`}
          />
        ) : null}

        <div className="poker-hand poker-hand-player">
          <div className="poker-hand-head">
            <span>ты</span>
            <strong>
              {playerHand && (phase === "done" || phase === "holding")
                ? CATEGORY_RU[playerHand.category]
                : ""}
            </strong>
          </div>
          <div className="poker-cards">
            {player.length === 0 ? (
              Array.from({ length: 5 }, (_, index) => <CardFace key={index} faceDown />)
            ) : (
              player.map((card, index) => (
                <CardFace
                  key={`${card.rank}-${card.suit}-p-${index}`}
                  card={card}
                  selected={phase === "holding" && holds[index]}
                  badge={phase === "holding" && holds[index] ? "HOLD" : undefined}
                  onClick={phase === "holding" && !busy ? () => toggleHold(index) : undefined}
                />
              ))
            )}
          </div>
        </div>
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        {phase === "holding" ? (
          <ActionButton onClick={() => void draw()} disabled={busy} hint="дилер тоже обновит руку">
            {busy ? "Меняем…" : "Заменить"}
          </ActionButton>
        ) : (
          <div className="dock-row">
            <StakePicker stake={stake} onChange={setStake} disabled={busy} />
            <ActionButton
              onClick={() => void deal()}
              disabled={busy}
              hint={`ставка ${stake} · 1 колода`}
            >
              {busy ? "Загрузка…" : phase === "done" ? "Ещё раз" : "Сдать"}
            </ActionButton>
          </div>
        )}
      </BetDock>
    </GameShell>
  );
}
