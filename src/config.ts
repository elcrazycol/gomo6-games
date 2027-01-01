import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { DonateMathConfig } from "./donate/engine";

export interface DonateConfig extends DonateMathConfig {
  /** Preset top-up amounts shown on the donate top-up screen. */
  amounts: number[];
  /** Maximum custom top-up accepted via `/donate <amount>`. */
  maxAmount: number;
  /** JSON file for persisting the donate pool. */
  storePath: string;
}

export interface LedgerConfig {
  /** JSON file for persisting game PnL totals. */
  storePath: string;
  /** Optional user ids allowed to run `/pnl`; empty means everyone. */
  adminIds: string[];
}

export interface WebAppConfig {
  /** Local HTTP port for the Mini App API (proxied by nginx). */
  port: number;
  /** Public Web App origin used to validate initData `aud`. Empty disables the check. */
  origin: string;
  /** Public Web App URL configured as the bot's menu button. */
  url: string;
  /** JSON file for balances, profile stats and payment history. */
  dataPath: string;
  /** Local-only preview mode (no initData required, demo balance/topup). */
  demo: boolean;
}

export interface GamesConfig {
  token: string;
  baseUrl: string;
  stakes: number[];
  paymentTtlSeconds: number;
  /** Return-to-player factor for probability-based games (Hi-Lo). */
  rtp: number;
  donate: DonateConfig;
  ledger: LedgerConfig;
  /** Mini App API/runtime settings; defaults are applied when omitted. */
  webapp?: WebAppConfig;
  /** JSON file persisting pending payment requests across restarts. */
  paymentsStorePath?: string;
}

/** Minimal .env loader (KEY=VALUE) — existing process.env variables win. */
export function loadEnvFile(file = ".env"): void {
  const path = resolve(process.cwd(), file);
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function parseStakes(raw: string | undefined): number[] {
  const defaults = [5, 10, 25, 50];
  if (!raw || !raw.trim()) return defaults;
  const stakes = Array.from(
    new Set(
      raw
        .split(/[,\s]+/)
        .map((part) => Number.parseInt(part.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ).sort((a, b) => a - b);
  // The direct-payment UX pre-creates one pending request per stake and the
  // backend allows at most 5 pending requests per bot+user.
  const limited = stakes.slice(0, 5);
  return limited.length > 0 ? limited : defaults;
}

function parseTtl(raw: string | undefined): number {
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  if (!Number.isFinite(n) || n <= 0) return 600;
  return Math.min(n, 600);
}

function parseRtp(raw: string | undefined): number {
  const n = raw ? Number.parseFloat(raw) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > 1) return 0.98;
  return n;
}

function parseNumberInRange(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number.parseFloat(raw.trim());
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return n;
}

function parseAmounts(raw: string | undefined): number[] {
  const defaults = [10, 25, 50, 100];
  if (!raw || !raw.trim()) return defaults;
  const amounts = Array.from(
    new Set(
      raw
        .split(/[,\s]+/)
        .map((part) => Number.parseInt(part.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0 && n <= 1_000_000),
    ),
  ).sort((a, b) => a - b);
  // The backend allows at most 5 pending payment requests per bot+user.
  const limited = amounts.slice(0, 5);
  return limited.length > 0 ? limited : defaults;
}

function parseDonateConfig(env: NodeJS.ProcessEnv): DonateConfig {
  const dailyRate = parseNumberInRange(env.DONATE_DAILY_RATE, 0.015, 0, 0.1);
  const reserveMult = parseNumberInRange(env.DONATE_RESERVE_MULT, 4, 1, 100);
  const slashCap = parseNumberInRange(env.DONATE_SLASH_CAP, 0.25, 0, 1);
  const healthFull = parseNumberInRange(env.DONATE_HEALTH_FULL, 1.5, 1.01, 100);
  let healthThrottle = parseNumberInRange(env.DONATE_HEALTH_THROTTLE, 1.1, 1, 100);
  if (healthThrottle >= healthFull) {
    healthThrottle = Math.max(1, healthFull - 0.01);
  }
  const maxAmount = Math.floor(parseNumberInRange(env.DONATE_MAX_AMOUNT, 1_000_000, 1, 1e9));
  const storePath = (env.DONATE_STORE_PATH ?? "data/donate.json").trim() || "data/donate.json";
  return {
    dailyRate,
    reserveMult,
    slashCap,
    healthFull,
    healthThrottle,
    amounts: parseAmounts(env.DONATE_AMOUNTS),
    maxAmount,
    storePath,
  };
}

function parseAdminIds(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  return Array.from(
    new Set(
      raw
        .split(/[,\s]+/)
        .map((part) => part.trim())
        .filter((part) => part.length > 0),
    ),
  );
}

function parseLedgerConfig(env: NodeJS.ProcessEnv): LedgerConfig {
  return {
    storePath: (env.LEDGER_STORE_PATH ?? "data/ledger.json").trim() || "data/ledger.json",
    adminIds: parseAdminIds(env.PNL_ADMIN_IDS),
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GamesConfig {
  const token = (env.GOMO6_BOT_TOKEN ?? "").trim();
  if (!token) {
    throw new Error(
      "GOMO6_BOT_TOKEN is required. Copy .env.example to .env and paste the bot token.",
    );
  }
  const baseUrl = (env.GOMO6_BASE_URL ?? env.GOMO6_API_BASE ?? "http://localhost:8080")
    .trim()
    .replace(/\/+$/, "");
  const webappPortRaw = Number.parseInt(env.WEBAPP_PORT ?? "3000", 10);
  return {
    token,
    baseUrl,
    stakes: parseStakes(env.GAME_STAKES),
    paymentTtlSeconds: parseTtl(env.PAYMENT_TTL_SECONDS),
    rtp: parseRtp(env.GAME_RTP),
    donate: parseDonateConfig(env),
    ledger: parseLedgerConfig(env),
    webapp: {
      port: Number.isFinite(webappPortRaw) && webappPortRaw > 0 ? webappPortRaw : 3000,
      origin:
        env.WEBAPP_ORIGIN !== undefined
          ? env.WEBAPP_ORIGIN.trim().replace(/\/+$/, "")
          : "https://g6-games.wtfchan.lol",
      url: (env.WEBAPP_URL ?? "https://g6-games.wtfchan.lol/").trim() || "https://g6-games.wtfchan.lol/",
      dataPath: (env.WEBAPP_DATA_PATH ?? "data/webapp.json").trim() || "data/webapp.json",
      demo: env.WEBAPP_DEMO === "1" || env.WEBAPP_DEMO === "true",
    },
    paymentsStorePath:
      (env.PAYMENTS_STORE_PATH ?? "data/payments.json").trim() || "data/payments.json",
  };
}
