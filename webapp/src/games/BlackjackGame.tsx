import { useState } from "react";
import {
  handTotal,
  type Card,
  type RoundResult,
  type Settlement,
} from "@engine/blackjack/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { CardFace } from "@/components/CardFace";
import { ActionButton, OutcomeBanner, StakePicker } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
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
  const { refresh } = useGameStore();
  const guard = useAbandonGuard("blackjack");
  const [stake, setStake] = useState(10);
  const [phase, setPhase] = useState<"idle" | "playing" | "done">("idle");
  const [roundId, setRoundId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [player, setPlayer] = useState<Card[]>([]);
  const [dealer, setDealer] = useState<Card[]>([]);
  const [dealerUp, setDealerUp] = useState<Card | null>(null);
  const [outcome, setOutcome] = useState<Settlement | null>(null);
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
        playing: boolean;
        dealer?: Card[];
        outcome?: Settlement;
        balance: number;
      }>("/blackjack/deal", { stake });
      setRoundId(res.roundId);
      setPlayer(res.player);
      setDealerUp(res.dealerUp);
      setDealer(res.dealer ?? []);
      setOutcome(res.outcome ?? null);
      setPhase(res.playing ? "playing" : "done");
      if (res.playing) guard.markActive(res.roundId);
      else guard.clearActive();
      void refresh();
      if (res.outcome) haptic(res.outcome.profit > 0 ? "success" : res.outcome.profit < 0 ? "error" : "select");
      else haptic("tap");
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const hit = async () => {
    if (phase !== "playing" || !roundId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{
        card: Card;
        player: Card[];
        total: number;
        playing: boolean;
        dealer?: Card[];
        outcome?: Settlement;
        balance: number;
      }>("/blackjack/hit", { roundId });
      setPlayer(res.player);
      if (!res.playing) {
        if (res.dealer) setDealer(res.dealer);
        if (res.outcome) setOutcome(res.outcome);
        setPhase("done");
        guard.clearActive();
        void refresh();
        haptic(res.outcome && res.outcome.profit > 0 ? "success" : "error");
      } else {
        haptic("select");
      }
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const stand = async () => {
    if (phase !== "playing" || !roundId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{
        player: Card[];
        dealer: Card[];
        outcome: Settlement;
        balance: number;
      }>("/blackjack/stand", { roundId });
      setPlayer(res.player);
      setDealer(res.dealer);
      setOutcome(res.outcome);
      setPhase("done");
      guard.clearActive();
      void refresh();
      haptic(res.outcome.profit > 0 ? "success" : res.outcome.profit < 0 ? "error" : "select");
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const playing = phase === "playing";
  const playerTotal = handTotal(player);
  const dealerVisibleTotal = dealerUp ? handTotal([dealerUp]) : 0;
  const dealerTotal = dealer.length ? handTotal(dealer) : dealerUp ? handTotal([dealerUp]) : 0;

  return (
    <GameShell gameId="blackjack" onBack={onBack}>
      <section className="stage stage-blackjack">
        <div className="bj-hand bj-hand-dealer">
          <div className="bj-hand-head">
            <span>дилер</span>
            <strong>{dealer.length ? dealerTotal : playing && dealerUp ? `${dealerVisibleTotal} + ?` : ""}</strong>
          </div>
          <div className="bj-cards">
            {dealer.length > 0 ? (
              dealer.map((card, index) => (
                <CardFace key={`${card.rank}-${card.suit}-${index}`} card={card} />
              ))
            ) : dealerUp ? (
              <>
                <CardFace card={dealerUp} />
                <CardFace faceDown />
              </>
            ) : (
              <>
                <CardFace faceDown />
                <CardFace faceDown />
              </>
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

        <div className="bj-hand bj-hand-player">
          <div className="bj-hand-head">
            <span>ты</span>
            <strong>{player.length ? playerTotal : ""}</strong>
          </div>
          <div className="bj-cards">
            {player.length === 0 ? (
              <>
                <CardFace faceDown />
                <CardFace faceDown />
              </>
            ) : (
              player.map((card, index) => (
                <CardFace key={`${card.rank}-${card.suit}-${index}`} card={card} />
              ))
            )}
          </div>
        </div>
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        {playing ? (
          <div className="hilo-actions">
            <ActionButton
              variant="secondary"
              onClick={() => void hit()}
              disabled={busy}
              hint={`сумма ${playerTotal}`}
            >
              Ещё
            </ActionButton>
            <ActionButton
              onClick={() => void stand()}
              disabled={busy}
              hint={`дилер: ${dealerVisibleTotal} + ?`}
            >
              Хватит
            </ActionButton>
          </div>
        ) : (
          <div className="dock-row">
            <StakePicker stake={stake} onChange={setStake} disabled={busy} />
            <ActionButton
              onClick={() => void deal()}
              disabled={busy}
              hint={`ставка ${stake} · выплата 1:1`}
            >
              {busy ? "Загрузка…" : phase === "done" ? "Ещё раз" : "Сдать карты"}
            </ActionButton>
          </div>
        )}
      </BetDock>
    </GameShell>
  );
}
