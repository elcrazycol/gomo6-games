import { useEffect, useRef, useState } from "react";
import { createShoe, type Card } from "@engine/deck";
import {
  drawDealerCards,
  evaluatePokerHand,
  settlePoker,
  type PokerCategory,
  type PokerSettlement,
} from "@engine/poker/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { CardFace } from "@/components/CardFace";
import { ActionButton, OutcomeBanner, StakePicker } from "@/components/ui";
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
  const { beginRound, settleRound } = useGameStore();
  const guard = useAbandonGuard("poker");
  const [stake, setStake] = useState(10);
  const [phase, setPhase] = useState<"idle" | "holding" | "done">("idle");
  const [player, setPlayer] = useState<Card[]>([]);
  const [dealer, setDealer] = useState<Card[]>([]);
  const [holds, setHolds] = useState<boolean[]>([false, false, false, false, false]);
  const [outcome, setOutcome] = useState<PokerSettlement | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const deckRef = useRef<Card[]>([]);

  useEffect(() => {
    deckRef.current = [];
  }, []);

  const deal = () => {
    if (!beginRound(stake)) {
      setMessage("Не хватает дропсов — пополни демо-баланс.");
      return;
    }
    guard.markActive(stake);
    setMessage(null);
    setOutcome(null);
    const deck = createShoe(1);
    const p: Card[] = [];
    const d: Card[] = [];
    for (let i = 0; i < 5; i++) {
      p.push(deck.pop() as Card);
      d.push(deck.pop() as Card);
    }
    deckRef.current = deck;
    setPlayer(p);
    setDealer(d);
    setHolds([false, false, false, false, false]);
    setPhase("holding");
    haptic("tap");
  };

  const toggleHold = (index: number) => {
    if (phase !== "holding") return;
    haptic("select");
    setHolds((prev) => prev.map((value, i) => (i === index ? !value : value)));
  };

  const draw = () => {
    if (phase !== "holding") return;
    const deck = deckRef.current;
    const nextPlayer = player.map((card, index) => (holds[index] ? card : (deck.pop() as Card)));
    const nextDealer = drawDealerCards(dealer, deck);
    const settlement = settlePoker(nextPlayer, nextDealer, stake);
    setPlayer(nextPlayer);
    setDealer(nextDealer);
    setOutcome(settlement);
    setPhase("done");
    guard.clearActive();
    settleRound("poker", stake, settlement.payout, {
      multiplier: settlement.result === "win" ? settlement.multiplier : settlement.result === "push" ? 1 : 0,
      detail: `${CATEGORY_RU[settlement.playerHand.category].toLowerCase()} против ${CATEGORY_RU[settlement.dealerHand.category].toLowerCase()}`,
    });
    haptic(settlement.result === "win" ? "success" : settlement.result === "lose" ? "error" : "select");
  };

  const heldCount = holds.filter(Boolean).length;
  const playerHand = player.length === 5 ? evaluatePokerHand(player) : null;
  const dealerHand = dealer.length === 5 ? evaluatePokerHand(dealer) : null;

  return (
    <GameShell gameId="poker" onBack={onBack}>
      <section className="stage stage-poker">
        <div className="stage-meta">
          <span>видеопокер 1:1</span>
          <span className="stage-meta-accent">
            {phase === "holding" ? `оставлено ${heldCount} из 5` : "собери старше дилера"}
          </span>
        </div>
        <div className="poker-hand">
          <div className="poker-hand-head">
            <span>дилер</span>
            <strong>
              {phase === "done" && dealerHand
                ? CATEGORY_RU[dealerHand.category]
                : phase === "holding"
                  ? "закрыт"
                  : "—"}
            </strong>
          </div>
          <div className="poker-cards">
            {dealer.length === 0 ? (
              Array.from({ length: 5 }, (_, i) => <div key={i} className="playing-card is-small is-empty" />)
            ) : (
              dealer.map((card, index) => (
                <CardFace
                  key={`${card.rank}-${card.suit}-d-${index}`}
                  card={card}
                  small
                  faceDown={phase === "holding" && index > 0}
                />
              ))
            )}
          </div>
        </div>

        <div className="poker-vs">VS</div>

        <div className="poker-hand">
          <div className="poker-hand-head">
            <span>твоя рука</span>
            <strong>
              {playerHand && (phase === "done" || phase === "holding")
                ? CATEGORY_RU[playerHand.category]
                : "—"}
            </strong>
          </div>
          <div className="poker-cards">
            {player.length === 0 ? (
              Array.from({ length: 5 }, (_, i) => <div key={i} className="playing-card is-small is-empty" />)
            ) : (
              player.map((card, index) => (
                <CardFace
                  key={`${card.rank}-${card.suit}-p-${index}`}
                  card={card}
                  small
                  selected={phase === "holding" && holds[index]}
                  badge={phase === "holding" && holds[index] ? "HOLD" : undefined}
                  onClick={phase === "holding" ? () => toggleHold(index) : undefined}
                />
              ))
            )}
          </div>
        </div>

        {phase === "holding" ? (
          <p className="stage-hint">Нажми на карты, которые хочешь оставить, затем замени остальные.</p>
        ) : null}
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
            subtitle={
              phase === "done"
                ? `${CATEGORY_RU[outcome.playerHand.category]} против ${CATEGORY_RU[outcome.dealerHand.category]}`
                : undefined
            }
          />
        ) : null}
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        {phase === "holding" ? (
          <div className="dock-row">
            <div className="dock-readout">
              <span>ставка {stake}</span>
              <strong>{heldCount ? `держим ${heldCount}` : "меняем все"}</strong>
            </div>
            <ActionButton onClick={draw} hint="дилер тоже обновит руку">
              Заменить
            </ActionButton>
          </div>
        ) : (
          <div className="dock-row">
            <StakePicker stake={stake} onChange={setStake} />
            <ActionButton onClick={deal} hint={`ставка ${stake} · 1 колода`}>
              {phase === "done" ? "Ещё раз" : "Сдать"}
            </ActionButton>
          </div>
        )}
      </BetDock>
    </GameShell>
  );
}
