import { useState } from "react";
import {
  DEFAULT_TOWER_PRESET,
  TOWER_PRESETS,
  generateTower,
  towerMultiplier,
  towerPayout,
  towerPreset,
  type TowerPresetKey,
} from "@engine/tower/engine";
import { BetDock, GameShell } from "@/components/GameShell";
import { ActionButton, OutcomeBanner, Segmented, StakePicker } from "@/components/ui";
import { RTP } from "@/data/games";
import { formatDrops, formatMult, formatSigned, formatSignedDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";
import { useAbandonGuard } from "@/state/useAbandonGuard";

interface TowerOutcome {
  type: "cashout" | "trap";
  payout: number;
  multiplier: number;
}

export function TowerGame({ onBack }: { onBack: () => void }) {
  const { beginRound, settleRound } = useGameStore();
  const guard = useAbandonGuard("tower");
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

  const start = () => {
    if (!beginRound(stake)) {
      setMessage("Не хватает дропсов — пополни демо-баланс.");
      return;
    }
    guard.markActive(stake);
    setMessage(null);
    setOutcome(null);
    setHitFloor(null);
    setHitDoor(null);
    setTraps(generateTower(presetKey));
    setOpened([]);
    setPhase("playing");
    haptic("tap");
  };

  const cashout = () => {
    if (phase !== "playing" || opened.length === 0) return;
    const multiplier = towerMultiplier(preset, opened.length, RTP);
    const payout = towerPayout(stake, preset, opened.length, RTP);
    setPhase("done");
    setOutcome({ type: "cashout", payout, multiplier });
    guard.clearActive();
    settleRound("tower", stake, payout, {
      multiplier,
      detail: `этаж ${opened.length} из ${preset.floors}`,
    });
    haptic("success");
  };

  const chooseDoor = (door: number) => {
    if (phase !== "playing") return;
    const floor = opened.length;
    const floorTraps = traps[floor] ?? [];
    if (floorTraps.includes(door)) {
      setHitFloor(floor);
      setHitDoor(door);
      setPhase("done");
      setOutcome({ type: "trap", payout: 0, multiplier: 0 });
      guard.clearActive();
      settleRound("tower", stake, 0, { detail: `ловушка на этаже ${floor + 1}` });
      haptic("error");
      return;
    }
    const next = [...opened, door];
    setOpened(next);
    if (next.length >= preset.floors) {
      const multiplier = towerMultiplier(preset, next.length, RTP);
      const payout = towerPayout(stake, preset, next.length, RTP);
      setPhase("done");
      setOutcome({ type: "cashout", payout, multiplier });
      guard.clearActive();
      settleRound("tower", stake, payout, {
        multiplier,
        detail: "башня пройдена",
      });
      haptic("success");
    } else {
      haptic("select");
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
                          disabled={!active}
                          onClick={() => chooseDoor(door)}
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
              onClick={cashout}
              disabled={opened.length === 0}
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
              <ActionButton onClick={start} hint={`ставка ${stake} · ${preset.label.toLowerCase()}`}>
                {phase === "done" ? "Ещё раз" : "Войти в башню"}
              </ActionButton>
            </div>
          </>
        )}
      </BetDock>
    </GameShell>
  );
}
