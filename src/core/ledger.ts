import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { formatDrops } from "../utils/drops";

export interface PnlBucket {
  stakeCount: number;
  stakeVolume: number;
  payoutCount: number;
  payoutVolume: number;
}

export interface PnlLedgerState {
  version: 1;
  /** All-time totals per game key. */
  games: Record<string, PnlBucket>;
  /** UTC date (YYYY-MM-DD) → game key → daily totals. */
  days: Record<string, Record<string, PnlBucket>>;
  /** Payment ids already counted as stakes (dedupe repeated paid updates). */
  processedStakes: string[];
  /** Payout idempotency keys already counted (dedupe retries). */
  processedPayouts: string[];
}

export interface PnlSnapshot {
  total: PnlBucket;
  games: Record<string, PnlBucket>;
  today: Record<string, PnlBucket>;
  todayKey: string;
}

export interface PnlRecorder {
  recordStake(game: string, amount: number, paymentId: string): boolean;
  recordPayout(game: string, amount: number, idempotencyKey: string): boolean;
}

export interface PnlStore {
  load(): PnlLedgerState;
  save(state: PnlLedgerState): void;
}

const MAX_DEDUPE = 5000;

const GAME_LABELS: Record<string, string> = {
  blackjack: "Блэкджек",
  hilo: "hilo",
  dice: "Кубик",
  poker: "Видеопокер",
  mines: "Mines",
  baccarat: "Бакара",
};

function emptyBucket(): PnlBucket {
  return { stakeCount: 0, stakeVolume: 0, payoutCount: 0, payoutVolume: 0 };
}

function copyBucket(bucket: PnlBucket): PnlBucket {
  return { ...bucket };
}

export function utcDayKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function createLedgerState(): PnlLedgerState {
  return {
    version: 1,
    games: {},
    days: {},
    processedStakes: [],
    processedPayouts: [],
  };
}

export function sumBuckets(buckets: PnlBucket[]): PnlBucket {
  const total = emptyBucket();
  for (const bucket of buckets) {
    total.stakeCount += bucket.stakeCount;
    total.stakeVolume += bucket.stakeVolume;
    total.payoutCount += bucket.payoutCount;
    total.payoutVolume += bucket.payoutVolume;
  }
  return total;
}

function trimDedupe(list: string[]): void {
  if (list.length > MAX_DEDUPE) list.splice(0, list.length - MAX_DEDUPE);
}

export function recordStakeInState(
  state: PnlLedgerState,
  game: string,
  amount: number,
  paymentId: string,
  nowMs: number,
): boolean {
  if (!game || !paymentId || !Number.isFinite(amount) || amount <= 0) return false;
  if (state.processedStakes.includes(paymentId)) return false;
  state.processedStakes.push(paymentId);
  trimDedupe(state.processedStakes);

  const total = state.games[game] ?? (state.games[game] = emptyBucket());
  total.stakeCount += 1;
  total.stakeVolume += amount;

  const dayKey = utcDayKey(nowMs);
  const day = state.days[dayKey] ?? (state.days[dayKey] = {});
  const dayBucket = day[game] ?? (day[game] = emptyBucket());
  dayBucket.stakeCount += 1;
  dayBucket.stakeVolume += amount;
  return true;
}

export function recordPayoutInState(
  state: PnlLedgerState,
  game: string,
  amount: number,
  idempotencyKey: string,
  nowMs: number,
): boolean {
  if (!game || !idempotencyKey || !Number.isFinite(amount) || amount <= 0) return false;
  if (state.processedPayouts.includes(idempotencyKey)) return false;
  state.processedPayouts.push(idempotencyKey);
  trimDedupe(state.processedPayouts);

  const total = state.games[game] ?? (state.games[game] = emptyBucket());
  total.payoutCount += 1;
  total.payoutVolume += amount;

  const dayKey = utcDayKey(nowMs);
  const day = state.days[dayKey] ?? (state.days[dayKey] = {});
  const dayBucket = day[game] ?? (day[game] = emptyBucket());
  dayBucket.payoutCount += 1;
  dayBucket.payoutVolume += amount;
  return true;
}

export function computeRtp(bucket: PnlBucket): number | null {
  if (bucket.stakeVolume <= 0) return null;
  return bucket.payoutVolume / bucket.stakeVolume;
}

function normalizeBucket(raw: unknown): PnlBucket | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const num = (key: string, integer: boolean): number => {
    const n = Number(value[key]);
    if (!Number.isFinite(n) || n < 0) return 0;
    return integer ? Math.floor(n) : n;
  };
  return {
    stakeCount: num("stakeCount", true),
    stakeVolume: num("stakeVolume", false),
    payoutCount: num("payoutCount", true),
    payoutVolume: num("payoutVolume", false),
  };
}

function normalizeBucketMap(raw: unknown): Record<string, PnlBucket> {
  const result: Record<string, PnlBucket> = {};
  if (!raw || typeof raw !== "object") return result;
  for (const [game, rawBucket] of Object.entries(raw as Record<string, unknown>)) {
    const bucket = normalizeBucket(rawBucket);
    if (bucket) result[game] = bucket;
  }
  return result;
}

function normalizeLedgerState(raw: unknown): PnlLedgerState {
  if (!raw || typeof raw !== "object") return createLedgerState();
  const value = raw as Record<string, unknown>;
  const days: Record<string, Record<string, PnlBucket>> = {};
  if (value.days && typeof value.days === "object") {
    for (const [dayKey, rawDay] of Object.entries(value.days as Record<string, unknown>)) {
      days[dayKey] = normalizeBucketMap(rawDay);
    }
  }
  const stringList = (rawList: unknown): string[] =>
    Array.isArray(rawList) ? rawList.filter((item): item is string => typeof item === "string") : [];
  return {
    version: 1,
    games: normalizeBucketMap(value.games),
    days,
    processedStakes: stringList(value.processedStakes),
    processedPayouts: stringList(value.processedPayouts),
  };
}

/** Atomic JSON persistence for the PnL ledger. */
export class JsonPnlStore implements PnlStore {
  constructor(private readonly filePath: string) {}

  load(): PnlLedgerState {
    try {
      const text = readFileSync(this.filePath, "utf8");
      return normalizeLedgerState(JSON.parse(text));
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") {
        console.warn(`[ledger] failed to read ${this.filePath}:`, (err as Error).message);
      }
      return createLedgerState();
    }
  }

  save(state: PnlLedgerState): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
    renameSync(tmp, this.filePath);
  }
}

export class PnlLedger implements PnlRecorder {
  private readonly state: PnlLedgerState;

  constructor(
    private readonly store: PnlStore,
    private readonly now: () => number = Date.now,
  ) {
    this.state = store.load();
  }

  recordStake(game: string, amount: number, paymentId: string): boolean {
    const recorded = recordStakeInState(this.state, game, amount, paymentId, this.now());
    if (recorded) this.store.save(this.state);
    return recorded;
  }

  recordPayout(game: string, amount: number, idempotencyKey: string): boolean {
    const recorded = recordPayoutInState(this.state, game, amount, idempotencyKey, this.now());
    if (recorded) this.store.save(this.state);
    return recorded;
  }

  snapshot(nowMs: number = this.now()): PnlSnapshot {
    const games: Record<string, PnlBucket> = {};
    for (const [game, bucket] of Object.entries(this.state.games)) {
      games[game] = copyBucket(bucket);
    }
    const todayKey = utcDayKey(nowMs);
    const today: Record<string, PnlBucket> = {};
    for (const [game, bucket] of Object.entries(this.state.days[todayKey] ?? {})) {
      today[game] = copyBucket(bucket);
    }
    return {
      total: sumBuckets(Object.values(games)),
      games,
      today,
      todayKey,
    };
  }
}

function formatProfit(bucket: PnlBucket): string {
  const profit = bucket.stakeVolume - bucket.payoutVolume;
  const abs = Math.abs(profit);
  const rounded = Number.isInteger(abs) ? abs : Math.round(abs * 100) / 100;
  return `${profit >= 0 ? "+" : "-"}${formatDrops(rounded)}`;
}

function formatRtp(bucket: PnlBucket): string {
  const rtp = computeRtp(bucket);
  if (rtp === null) return "—";
  return `${(rtp * 100).toFixed(1).replace(".", ",")}%`;
}

function gameLine(game: string, bucket: PnlBucket): string {
  const label = GAME_LABELS[game] ?? game;
  return `• <b>${label}</b>: ставок ${bucket.stakeCount} (${formatDrops(bucket.stakeVolume)}) → выплат ${bucket.payoutCount} (${formatDrops(bucket.payoutVolume)}), профит ${formatProfit(bucket)}, RTP ${formatRtp(bucket)}`;
}

function summaryLine(prefix: string, bucket: PnlBucket): string {
  return `${prefix}: ставок ${bucket.stakeCount} (${formatDrops(bucket.stakeVolume)}) → выплат ${bucket.payoutCount} (${formatDrops(bucket.payoutVolume)}), профит ${formatProfit(bucket)}, RTP ${formatRtp(bucket)}`;
}

/** Formats a HTML report for the `/pnl` command. */
export function formatPnlReport(snapshot: PnlSnapshot): string {
  const lines: string[] = ["<b>📊 PnL по играм</b>"];
  const gameKeys = Object.keys(snapshot.games).sort(
    (a, b) =>
      snapshot.games[b].stakeVolume - snapshot.games[a].stakeVolume || a.localeCompare(b),
  );
  if (gameKeys.length === 0) {
    lines.push("", "Пока нет записанных ставок.");
    return lines.join("\n");
  }
  lines.push("", "<b>За всё время</b>");
  for (const game of gameKeys) lines.push(gameLine(game, snapshot.games[game]));
  lines.push("", `<b>${summaryLine("Итого", snapshot.total)}</b>`);

  const todayKeys = Object.keys(snapshot.today).sort(
    (a, b) =>
      snapshot.today[b].stakeVolume - snapshot.today[a].stakeVolume || a.localeCompare(b),
  );
  if (todayKeys.length > 0) {
    lines.push("", `<b>Сегодня (UTC ${snapshot.todayKey})</b>`);
    for (const game of todayKeys) lines.push(gameLine(game, snapshot.today[game]));
    const dayTotal = sumBuckets(Object.values(snapshot.today));
    lines.push("", `<b>${summaryLine("Итого за сегодня", dayTotal)}</b>`);
  }
  return lines.join("\n");
}
