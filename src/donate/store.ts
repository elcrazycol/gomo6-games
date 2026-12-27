import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createDonateState, type DonateState, type DonateUser } from "./engine";

export interface DonateStore {
  load(nowMs: number): DonateState;
  save(state: DonateState): void;
}

function normalizeUser(raw: unknown): DonateUser | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const deposited = Number(value.deposited);
  const withdrawn = Number(value.withdrawn);
  const shares = Number(value.shares);
  const withdrawSeq = Number(value.withdrawSeq);
  if (![deposited, withdrawn, shares].every((n) => Number.isFinite(n) && n >= 0)) return null;
  const user: DonateUser = {
    deposited,
    withdrawn,
    shares,
    withdrawSeq: Number.isFinite(withdrawSeq) && withdrawSeq >= 0 ? Math.floor(withdrawSeq) : 0,
  };
  const pending = value.pendingWithdrawal as Record<string, unknown> | undefined;
  if (pending && typeof pending === "object") {
    const key = typeof pending.key === "string" ? pending.key : "";
    const amount = Number(pending.amount);
    const chatId = typeof pending.chatId === "string" ? pending.chatId : "";
    if (key && chatId && Number.isFinite(amount) && amount > 0) {
      user.pendingWithdrawal = { key, amount, chatId };
    }
  }
  return user;
}

function normalizeState(raw: unknown, nowMs: number): DonateState {
  if (!raw || typeof raw !== "object") return createDonateState(nowMs);
  const value = raw as Record<string, unknown>;
  const price = Number(value.price);
  const lastAccrualDay = Number(value.lastAccrualDay);
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(lastAccrualDay)) {
    return createDonateState(nowMs);
  }
  const users: Record<string, DonateUser> = {};
  if (value.users && typeof value.users === "object") {
    for (const [id, rawUser] of Object.entries(value.users as Record<string, unknown>)) {
      const user = normalizeUser(rawUser);
      if (user) users[id] = user;
    }
  }
  const totalShares = Object.values(users).reduce((sum, user) => sum + user.shares, 0);
  const processedPayments = Array.isArray(value.processedPayments)
    ? value.processedPayments.filter((id): id is string => typeof id === "string")
    : [];
  return {
    version: 1,
    price,
    lastAccrualDay: Math.floor(lastAccrualDay),
    totalShares,
    users,
    processedPayments,
  };
}

/** Atomic JSON persistence for the donate pool state. */
export class JsonDonateStore implements DonateStore {
  constructor(private readonly filePath: string) {}

  load(nowMs: number): DonateState {
    try {
      const text = readFileSync(this.filePath, "utf8");
      return normalizeState(JSON.parse(text), nowMs);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") {
        console.warn(`[donate] failed to read ${this.filePath}:`, (err as Error).message);
      }
      return createDonateState(nowMs);
    }
  }

  save(state: DonateState): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
    renameSync(tmp, this.filePath);
  }
}
