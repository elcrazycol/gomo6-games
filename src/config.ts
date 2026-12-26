import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface GamesConfig {
  token: string;
  baseUrl: string;
  stakes: number[];
  paymentTtlSeconds: number;
  /** Return-to-player factor for probability-based games (Hi-Lo). */
  rtp: number;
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
  return {
    token,
    baseUrl,
    stakes: parseStakes(env.GAME_STAKES),
    paymentTtlSeconds: parseTtl(env.PAYMENT_TTL_SECONDS),
    rtp: parseRtp(env.GAME_RTP),
  };
}
