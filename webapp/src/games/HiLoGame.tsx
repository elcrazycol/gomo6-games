import { useState } from "react";
import type { Card } from "@engine/deck";
import type { HiLoChoice, HiLoOdds } from "@engine/hilo/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { CardFace } from "@/components/CardFace";
import { ActionButton, OutcomeBanner, StakePicker } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { formatMult, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

interface HiLoOutcome {
  tone: "win" | "lose" | "neutral";
  title: string;
  subtitle: string;
}

export function HiLoGame({ onBack }: { onBack: () => void }) {
  const { refresh } = useGameStore();
  const guard = useAbandonGuard("hilo");
  const [stake, setStake] = useState(10);
  const [phase, setPhase] = useState<"idle" | "playing" | "done">("idle");
  const [roundId, setRoundId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState<Card | null>(null);
  const [previous, setPrevious] = useState<Card | null>(null);
  const [multiplier, setMultiplier] = useState(1);
  const [streak, setStreak] = useState(0);
  const [odds, setOdds] = useState<HiLoOdds | null>(null);
  const [outcome, setOutcome] = useState<HiLoOutcome | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{
        roundId: string;
        card: Card;
        odds: HiLoOdds;
        balance: number;
      }>("/hilo/start", { stake });
      setRoundId(res.roundId);
      guard.markActive(res.roundId);
      setCurrent(res.card);
      setPrevious(null);
      setMultiplier(1);
      setStreak(0);
      setOdds(res.odds);
      setOutcome(null);
      setPhase("playing");
      void refresh();
      haptic("tap");
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const guess = async (choice: HiLoChoice) => {
    if (phase !== "playing" || !current || !odds || !roundId || busy) return;
    const option = odds[choice];
    if (!option) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{
        result: "win" | "lose" | "tie";
        previous: Card;
        card: Card;
        multiplier: number;
        streak: number;
        odds: HiLoOdds | null;
        payout: number;
        settled: boolean;
        balance: number;
      }>("/hilo/guess", { roundId, choice });
      void refresh();
      setPrevious(res.previous);
      setCurrent(res.card);
      if (res.result === "win") {
        setMultiplier(res.multiplier);
        setStreak(res.streak);
        setOdds(res.odds);
        setOutcome({
          tone: "win",
          title: `Угадал · ×${res.multiplier.toFixed(2)}`,
          subtitle: `стрик ${res.streak} · можно забрать ${Math.floor(stake * res.multiplier)}`,
        });
        haptic("success");
      } else {
        setPhase("done");
        setOdds(null);
        setOutcome({
          tone: "lose",
          title: res.result === "tie" ? "Та же карта" : "Не угадал",
          subtitle: `ставка ${stake} сгорела`,
        });
        guard.clearActive();
        haptic("error");
      }
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const cashout = async () => {
    if (phase !== "playing" || streak <= 0 || !roundId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{ payout: number; multiplier: number; streak: number; balance: number }>(
        "/hilo/cashout",
        { roundId },
      );
      setPhase("done");
      setOutcome({
        tone: "win",
        title: formatSignedDrops(res.payout - stake),
        subtitle: `забрано ×${res.multiplier.toFixed(2)} после ${res.streak} ${res.streak === 1 ? "шага" : "шагов"}`,
      });
      guard.clearActive();
      void refresh();
      haptic("success");
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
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
                disabled={!odds.lower || busy}
                hint={odds.lower ? `×${odds.lower.multiplier.toFixed(2)}` : "—"}
                onClick={() => void guess("lower")}
              >
                Ниже
              </ActionButton>
              <ActionButton
                disabled={!odds.higher || busy}
                hint={odds.higher ? `×${odds.higher.multiplier.toFixed(2)}` : "—"}
                onClick={() => void guess("higher")}
              >
                Выше
              </ActionButton>
            </div>
            {streak > 0 ? (
              <ActionButton
                variant="quiet"
                onClick={() => void cashout()}
                disabled={busy}
                hint={`множитель ${formatMult(multiplier)}`}
              >
                Забрать {payoutPreview}
              </ActionButton>
            ) : null}
          </>
        ) : (
          <div className="dock-row">
            <StakePicker stake={stake} onChange={setStake} />
            <ActionButton
              onClick={() => void start()}
              disabled={busy}
              hint={`ставка ${stake} · 6 колод`}
            >
              {busy ? "Загрузка…" : phase === "done" ? "Ещё раз" : "Раздать"}
            </ActionButton>
          </div>
        )}
      </BetDock>
    </GameShell>
  );
}
