import { useEffect, useRef, useState } from "react";
import {
  createShoe,
  dealerShouldHit,
  handTotal,
  isBlackjack,
  settleRound as settleBlackjackRound,
  type Card,
  type RoundResult,
  type Settlement,
} from "@engine/blackjack/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { CardFace } from "@/components/CardFace";
import { ActionButton, OutcomeBanner, StakePicker } from "@/components/ui";
import { RTP } from "@/data/games";
import { formatSigned } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

const RESULT_LABELS: Record<RoundResult, string> = {
  blackjack: "Блэкджек!",
  win: "Победа",
  push: "Ничья",
  lose: "Дилер сильнее",
  bust: "Перебор",
};

export function BlackjackGame({ onBack }: { onBack: () => void }) {
  const { beginRound, settleRound } = useGameStore();
  const guard = useAbandonGuard("blackjack");
  const [stake, setStake] = useState(10);
  const [phase, setPhase] = useState<"idle" | "playing" | "done">("idle");
  const [player, setPlayer] = useState<Card[]>([]);
  const [dealer, setDealer] = useState<Card[]>([]);
  const [outcome, setOutcome] = useState<Settlement | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const deckRef = useRef<Card[]>([]);

  useEffect(() => {
    deckRef.current = [];
  }, []);

  const draw = (): Card => {
    if (deckRef.current.length < 12) deckRef.current = createShoe(6);
    return deckRef.current.pop() as Card;
  };

  const finish = (finalPlayer: Card[], initialDealer: Card[]) => {
    let d = [...initialDealer];
    while (dealerShouldHit(d)) d.push(draw());
    const settlement = settleBlackjackRound(finalPlayer, d, stake);
    setPlayer(finalPlayer);
    setDealer(d);
    setOutcome(settlement);
    setPhase("done");
    guard.clearActive();
    settleRound("blackjack", stake, settlement.payout, {
      multiplier: settlement.payout > 0 ? settlement.payout / stake : 0,
      detail: RESULT_LABELS[settlement.result],
    });
    haptic(settlement.profit > 0 ? "success" : settlement.profit < 0 ? "error" : "select");
  };

  const deal = () => {
    if (!beginRound(stake)) {
      setMessage("Не хватает дропсов — пополни демо-баланс.");
      return;
    }
    guard.markActive(stake);
    setMessage(null);
    setOutcome(null);
    deckRef.current = createShoe(6);
    const p = [draw(), draw()];
    const d = [draw(), draw()];
    setPlayer(p);
    setDealer(d);
    if (isBlackjack(p) || isBlackjack(d)) {
      finish(p, d);
    } else {
      setPhase("playing");
    }
    haptic("tap");
  };

  const hit = () => {
    if (phase !== "playing") return;
    const next = [...player, draw()];
    setPlayer(next);
    const total = handTotal(next);
    if (total > 21) {
      finish(next, dealer);
    } else if (total === 21) {
      finish(next, dealer);
    } else {
      haptic("select");
    }
  };

  const stand = () => {
    if (phase !== "playing") return;
    finish(player, dealer);
  };

  const playerTotal = handTotal(player);
  const dealerVisibleTotal = handTotal(dealer.slice(0, 1));
  const dealerTotal = handTotal(dealer);
  const playing = phase === "playing";

  return (
    <GameShell gameId="blackjack" onBack={onBack}>
      <section className="stage stage-blackjack">
        <div className="bj-hand">
          <div className="bj-hand-head">
            <span>дилер</span>
            <strong>{dealer.length ? (playing ? `${dealerVisibleTotal} + ?` : dealerTotal) : "—"}</strong>
          </div>
          <div className="bj-cards">
            {dealer.length === 0 ? (
              <>
                <div className="playing-card is-empty" />
                <div className="playing-card is-empty" />
              </>
            ) : (
              dealer.map((card, index) => (
                <CardFace key={`${card.rank}-${card.suit}-${index}`} card={card} faceDown={playing && index === 1} />
              ))
            )}
          </div>
        </div>

        <div className="bj-divider">
          <span>21</span>
        </div>

        <div className="bj-hand">
          <div className="bj-hand-head">
            <span>ты</span>
            <strong>{player.length ? playerTotal : "—"}</strong>
          </div>
          <div className="bj-cards">
            {player.length === 0 ? (
              <>
                <div className="playing-card is-empty" />
                <div className="playing-card is-empty" />
              </>
            ) : (
              player.map((card, index) => (
                <CardFace key={`${card.rank}-${card.suit}-${index}`} card={card} />
              ))
            )}
          </div>
        </div>

        {outcome ? (
          <OutcomeBanner
            compact
            tone={outcome.profit > 0 ? "win" : outcome.profit < 0 ? "lose" : "neutral"}
            title={
              outcome.profit === 0
                ? RESULT_LABELS[outcome.result]
                : `${RESULT_LABELS[outcome.result]} · ${formatSigned(outcome.profit)}`
            }
          />
        ) : null}
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        {playing ? (
          <div className="hilo-actions">
            <ActionButton variant="secondary" onClick={hit} hint={`сумма ${playerTotal}`}>
              Ещё
            </ActionButton>
            <ActionButton onClick={stand} hint={`дилер: ${dealerVisibleTotal} + ?`}>
              Хватит
            </ActionButton>
          </div>
        ) : (
          <div className="dock-row">
            <StakePicker stake={stake} onChange={setStake} />
            <ActionButton onClick={deal} hint={`ставка ${stake} · выплата 1:1`}>
              {phase === "done" ? "Ещё раз" : "Сдать карты"}
            </ActionButton>
          </div>
        )}
      </BetDock>
    </GameShell>
  );
}
