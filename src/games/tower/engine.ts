export type TowerPresetKey = "easy" | "medium" | "hard";

export interface TowerPreset {
  key: TowerPresetKey;
  /** Human-readable label shown in the image/status strip. */
  label: string;
  /** How many doors are on every floor. */
  doors: number;
  /** How many of those doors are traps on every floor. */
  traps: number;
  /** How many floors the tower has. */
  floors: number;
}

export const TOWER_PRESETS: readonly TowerPreset[] = [
  { key: "easy", label: "Легко", doors: 3, traps: 1, floors: 8 },
  { key: "medium", label: "Средне", doors: 2, traps: 1, floors: 7 },
  { key: "hard", label: "Хард", doors: 3, traps: 2, floors: 5 },
] as const;

export const DEFAULT_TOWER_PRESET: TowerPresetKey = "medium";

/** Hard cap on the cashout multiplier to keep the bot's bankroll safe. */
export const MAX_TOWER_MULTIPLIER = 250;

export interface TowerOdds {
  /** Floors already passed safely. */
  floorsPassed: number;
  /** Total floors in this tower. */
  floorsTotal: number;
  doors: number;
  traps: number;
  safeDoors: number;
  /** Probability the next door is safe. */
  nextSafeChance: number;
  /** Current cashout multiplier (RTP-adjusted, capped). */
  multiplier: number;
  /** Cashout payout for the given stake. */
  payout: number;
}

export function isTowerPresetKey(value: unknown): value is TowerPresetKey {
  return value === "easy" || value === "medium" || value === "hard";
}

export function towerPreset(preset: TowerPresetKey | TowerPreset): TowerPreset {
  if (typeof preset !== "string") return preset;
  return TOWER_PRESETS.find((item) => item.key === preset) ?? TOWER_PRESETS[1];
}

/** Randomly marks `traps` door indices as traps on a single floor. */
export function placeTraps(
  doors: number,
  traps: number,
  rng: () => number = Math.random,
): number[] {
  const total = Math.max(1, Math.floor(doors));
  const count = Math.max(0, Math.min(total - 1, Math.floor(traps)));
  const cells = Array.from({ length: total }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = cells[i];
    cells[i] = cells[j];
    cells[j] = tmp;
  }
  return cells.slice(0, count).sort((a, b) => a - b);
}

/** Generates trap positions for every floor of the tower. */
export function generateTower(
  preset: TowerPresetKey | TowerPreset,
  rng: () => number = Math.random,
): number[][] {
  const config = towerPreset(preset);
  const floors: number[][] = [];
  for (let floor = 0; floor < config.floors; floor++) {
    floors.push(placeTraps(config.doors, config.traps, rng));
  }
  return floors;
}

/** Probability of safely passing `floorsPassed` floors in a row. */
export function survivalChance(
  preset: TowerPresetKey | TowerPreset,
  floorsPassed: number,
): number {
  const config = towerPreset(preset);
  if (floorsPassed <= 0) return 1;
  if (floorsPassed > config.floors) return 0;
  const safe = config.doors - config.traps;
  let chance = 1;
  for (let i = 0; i < floorsPassed; i++) {
    chance *= safe / config.doors;
  }
  return chance;
}

/** RTP-adjusted multiplier after passing `floorsPassed` floors. */
export function towerMultiplier(
  preset: TowerPresetKey | TowerPreset,
  floorsPassed: number,
  rtp: number,
): number {
  if (floorsPassed <= 0) return 1;
  const chance = survivalChance(preset, floorsPassed);
  if (chance <= 0) return 0;
  return Math.min(MAX_TOWER_MULTIPLIER, Math.max(1, rtp / chance));
}

export function towerPayout(
  stake: number,
  preset: TowerPresetKey | TowerPreset,
  floorsPassed: number,
  rtp: number,
): number {
  if (stake <= 0) return 0;
  return Math.max(0, Math.floor(stake * towerMultiplier(preset, floorsPassed, rtp) + 1e-9));
}

/** Odds/state helper used by UI and tests. */
export function getTowerOdds(
  stake: number,
  preset: TowerPresetKey | TowerPreset,
  floorsPassed: number,
  rtp: number,
): TowerOdds {
  const config = towerPreset(preset);
  const safeDoors = config.doors - config.traps;
  return {
    floorsPassed,
    floorsTotal: config.floors,
    doors: config.doors,
    traps: config.traps,
    safeDoors,
    nextSafeChance: floorsPassed < config.floors ? safeDoors / config.doors : 0,
    multiplier: towerMultiplier(config, floorsPassed, rtp),
    payout: towerPayout(stake, config, floorsPassed, rtp),
  };
}
