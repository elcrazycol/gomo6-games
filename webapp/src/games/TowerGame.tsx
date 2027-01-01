import { useState } from "react";
import {
  DEFAULT_TOWER_PRESET,
  TOWER_PRESETS,
  towerMultiplier,
  towerPayout,
  towerPreset,
  type TowerPresetKey,
} from "@engine/tower/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { ActionButton, OutcomeBanner, Segmented, StakePicker } from "@/components/ui";
import { RTP } from "@/data/games";
import { api, errorMessage } from "@/lib/api";
import { formatDrops, formatMult, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

interface TowerOutcome {
  type: "cashout" | "trap";
  payout: number;
  multiplier: number;
}

export function TowerGame({ onBack }: { onBack: () => void }) {
  const { refresh } = useGameStore();
  const guard = useAbandonGuard("tower");
  const [roundId, setRoundId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stake, setStake] = useState(10);
  const [presetKey, setPresetKey] = useState<TowerPresetKey>(DEFAULT_TOWER_PRESET);
  const [phase, setPhase] = useState<"idle" | "playing" | "done">("idle");
  const [traps, setTraps] = useState<number[][]>([]);
  const [opened, setOpened] = useState<number[]>([]);
  const [hitFloor, setHitFloor] = useState<number | null>(null);
  const [hitDoor, setHitDoor] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<TowerOutcome | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const preset = towerPreset(presetKey);

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{ roundId: string; balance: number }>("/tower/start", {
        stake,
        preset: presetKey,
      });
      setRoundId(res.roundId);
      guard.markActive(res.roundId);
      setOutcome(null);
      setHitFloor(null);
      setHitDoor(null);
      setTraps([]);
      setOpened([]);
      setPhase("playing");
      void refresh();
      haptic("tap");
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const cashout = async () => {
    if (phase !== "playing" || opened.length === 0 || !roundId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{ payout: number; multiplier: number; balance: number }>(
        "/tower/cashout",
        { roundId },
      );
      setPhase("done");
      setOutcome({ type: "cashout", payout: res.payout, multiplier: res.multiplier });
      guard.clearActive();
      void refresh();
      haptic("success");
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const chooseDoor = async (door: number) => {
    if (phase !== "playing" || !roundId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{
        hit: boolean;
        floor: number;
        door: number;
        traps?: number[][];
        opened: number[];
        settled: boolean;
        payout: number;
        multiplier: number;
        balance: number;
      }>("/tower/step", { roundId, door });
      void refresh();
      if (res.hit) {
        setHitFloor(res.floor);
        setHitDoor(res.door);
        if (res.traps) setTraps(res.traps);
        setOpened(res.opened);
        setPhase("done");
        setOutcome({ type: "trap", payout: 0, multiplier: 0 });
        guard.clearActive();
        haptic("error");
        return;
      }
      setOpened(res.opened);
      if (res.settled) {
        setPhase("done");
        setOutcome({ type: "cashout", payout: res.payout, multiplier: res.multiplier });
        guard.clearActive();
        haptic("success");
      } else {
        haptic("select");
      }
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const currentMultiplier = opened.length > 0 ? towerMultiplier(preset, opened.length, RTP) : 1;
  const currentPayout = towerPayout(stake, preset, opened.length, RTP);
  const activeFloor = opened.length;

  return (
    <GameShell gameId="tower" onBack={onBack}>
      <section className="stage stage-tower">
        <div className="stage-meta">
          <span>{preset.floors} эт. · {preset.doors} дв. · {preset.traps} лов.</span>
          <span className="stage-meta-accent">{formatMult(currentMultiplier)}</span>
        </div>
        <div className="tower-stack">
          {Array.from({ length: preset.floors }, (_, index) => index)
            .reverse()
            .map((floor) => {
              const passed = floor < opened.length;
              const active = phase === "playing" && floor === opened.length;
              const revealed = phase === "done";
              const floorTraps = traps[floor] ?? [];
              const chosenDoor = opened[floor];
              const hit = hitFloor === floor;
              const floorMultiplier = towerMultiplier(preset, floor + 1, RTP);
              return (
                <div
                  key={floor}
                  className={[
                    "tower-floor",
                    passed ? "is-passed" : "",
                    active ? "is-active" : "",
                    revealed && hit ? "is-hit" : "",
                  ].join(" ")}
                >
                  <span className="tower-floor-num">{floor + 1}</span>
                  <div className="tower-doors">
                    {Array.from({ length: preset.doors }, (_, door) => {
                      const isChosen = passed && chosenDoor === door;
                      const isTrap = floorTraps.includes(door);
                      const showTrap = revealed && isTrap && !isChosen;
                      const isHitDoor = revealed && hit && hitDoor === door;
                      return (
                        <button
                          key={door}
                          type="button"
                          className={[
                            "tower-door",
                            isChosen ? "is-chosen" : "",
                            showTrap ? "is-trap" : "",
                            isHitDoor ? "is-hit" : "",
                            active ? "is-actionable" : "",
                          ].join(" ")}
                          disabled={!active || busy}
                          onClick={() => void chooseDoor(door)}
                        >
                          {isChosen ? "✓" : showTrap || isHitDoor ? "✕" : door + 1}
                        </button>
                      );
                    })}
                  </div>
                  <span className={`tower-floor-mult ${passed ? "is-passed" : ""}`}>
                    {formatMult(floorMultiplier)}
                  </span>
                </div>
              );
            })}
        </div>
        {outcome ? (
          <OutcomeBanner
            tone={outcome.type === "cashout" ? "win" : "lose"}
            title={
              outcome.type === "cashout"
                ? formatSignedDrops(outcome.payout - stake)
                : formatSignedDrops(-stake)
            }
            subtitle={
              outcome.type === "cashout"
                ? `${formatMult(outcome.multiplier)} · выплата ${formatDrops(outcome.payout)}`
                : "ловушка. Ставка сгорела"
            }
          />
        ) : null}
      </section>

      <BetDock>
        {message ? <p className="dock-message">{message}</p> : null}
        {phase === "playing" ? (
          <div className="dock-row">
            <div className="dock-readout">
              <span>этаж {Math.min(opened.length + 1, preset.floors)} из {preset.floors}</span>
              <strong>{opened.length ? formatDrops(currentPayout) : "—"}</strong>
            </div>
            <ActionButton
              onClick={() => void cashout()}
              disabled={opened.length === 0 || busy}
              variant={opened.length ? "primary" : "quiet"}
              hint={opened.length ? `множитель ${formatMult(currentMultiplier)}` : "выбери дверь"}
            >
              {opened.length ? `Забрать ${formatDrops(currentPayout)}` : "Выбери дверь"}
            </ActionButton>
          </div>
        ) : (
          <>
            <Segmented
              value={presetKey}
              onChange={(value) => setPresetKey(value)}
              options={TOWER_PRESETS.map((item) => ({
                value: item.key,
                label: <><span>{item.label}</span><em>{item.floors} эт.</em></>,
              }))}
            />
            <div className="dock-row">
              <StakePicker stake={stake} onChange={setStake} />
              <ActionButton
                onClick={() => void start()}
                disabled={busy}
                hint={`ставка ${stake} · ${preset.label.toLowerCase()}`}
              >
                {busy ? "Загрузка…" : phase === "done" ? "Ещё раз" : "Войти в башню"}
              </ActionButton>
            </div>
          </>
        )}
      </BetDock>
    </GameShell>
  );
}
