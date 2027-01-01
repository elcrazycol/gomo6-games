import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type WebGameId =
  | "crash"
  | "plinko"
  | "mines"
  | "tower"
  | "limbo"
  | "dice"
  | "hilo"
  | "blackjack"
  | "poker"
  | "baccarat";

export interface WebGameStat {
  games: number;
  stake: number;
  payout: number;
}

export interface WebHistoryEntry {
  id: string;
  game: WebGameId;
  stake: number;
  payout: number;
  multiplier?: number;
  detail?: string;
  at: number;
}

export interface WebUser {
  id: string;
  chatId: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  avatarUrl?: string;
  balance: number;
  stats: Partial<Record<WebGameId, WebGameStat>>;
  history: WebHistoryEntry[];
  createdAt: number;
  updatedAt: number;
}

export interface WebTopup {
  id: string;
  userId: string;
  amount: number;
  status: "pending" | "paid" | "declined" | "expired" | "cancelled";
  createdAt: number;
  resolvedAt?: number;
}

export interface WebWithdrawal {
  id: string;
  userId: string;
  amount: number;
  status: "pending" | "paid" | "failed";
  createdAt: number;
  resolvedAt?: number;
}

export interface WebAppState {
  version: 1;
  users: Record<string, WebUser>;
  topups: Record<string, WebTopup>;
  withdrawals: Record<string, WebWithdrawal>;
  processedPayments: string[];
}

export interface UserProfileSnapshot {
  id: string;
  username?: string;
  displayName: string;
  avatarUrl?: string | null;
  balance: number;
  stats: Partial<Record<WebGameId, WebGameStat>>;
  history: WebHistoryEntry[];
}

export interface SettledRound {
  balance: number;
  entry: WebHistoryEntry;
}

export interface PublicUserInfo {
  id: string;
  chatId: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  avatarUrl?: string;
}

const MAX_HISTORY = 100;
const MAX_PROCESSED = 5000;
const GAME_IDS = new Set<string>([
  "crash",
  "plinko",
  "mines",
  "tower",
  "limbo",
  "dice",
  "hilo",
  "blackjack",
  "poker",
  "baccarat",
]);

function createEmptyState(): WebAppState {
  return {
    version: 1,
    users: {},
    topups: {},
    withdrawals: {},
    processedPayments: [],
  };
}

function normalizeStat(raw: unknown): WebGameStat | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const num = (key: string): number => {
    const n = Number(value[key]);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  return { games: Math.floor(num("games")), stake: num("stake"), payout: num("payout") };
}

function normalizeUser(raw: unknown): WebUser | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== "string" || !value.id) return null;
  const stats: Partial<Record<WebGameId, WebGameStat>> = {};
  if (value.stats && typeof value.stats === "object") {
    for (const [game, stat] of Object.entries(value.stats as Record<string, unknown>)) {
      if (!GAME_IDS.has(game)) continue;
      const normalized = normalizeStat(stat);
      if (normalized) stats[game as WebGameId] = normalized;
    }
  }
  const history: WebHistoryEntry[] = Array.isArray(value.history)
    ? value.history
        .filter(
          (entry): entry is WebHistoryEntry =>
            Boolean(entry) &&
            typeof entry === "object" &&
            typeof (entry as WebHistoryEntry).game === "string" &&
            GAME_IDS.has((entry as WebHistoryEntry).game),
        )
        .map((entry) => ({
          id: String(entry.id ?? ""),
          game: entry.game,
          stake: Math.max(0, Math.floor(Number(entry.stake) || 0)),
          payout: Math.max(0, Math.floor(Number(entry.payout) || 0)),
          multiplier:
            entry.multiplier === undefined ? undefined : Number(entry.multiplier) || 0,
          detail: typeof entry.detail === "string" ? entry.detail : undefined,
          at: Number(entry.at) || Date.now(),
        }))
        .slice(0, MAX_HISTORY)
    : [];
  const balance = Number(value.balance);
  return {
    id: value.id,
    chatId: typeof value.chatId === "string" ? value.chatId : "",
    username: typeof value.username === "string" ? value.username : undefined,
    firstName: typeof value.firstName === "string" ? value.firstName : undefined,
    lastName: typeof value.lastName === "string" ? value.lastName : undefined,
    avatarUrl: typeof value.avatarUrl === "string" ? value.avatarUrl : undefined,
    balance: Number.isFinite(balance) ? Math.max(0, Math.floor(balance)) : 0,
    stats,
    history,
    createdAt: Number(value.createdAt) || Date.now(),
    updatedAt: Number(value.updatedAt) || Date.now(),
  };
}

function normalizeState(raw: unknown): WebAppState {
  if (!raw || typeof raw !== "object") return createEmptyState();
  const value = raw as Record<string, unknown>;
  const users: Record<string, WebUser> = {};
  if (value.users && typeof value.users === "object") {
    for (const rawUser of Object.values(value.users as Record<string, unknown>)) {
      const user = normalizeUser(rawUser);
      if (user) users[user.id] = user;
    }
  }
  const topups: Record<string, WebTopup> = {};
  if (value.topups && typeof value.topups === "object") {
    for (const [id, rawTopup] of Object.entries(value.topups as Record<string, unknown>)) {
      if (!rawTopup || typeof rawTopup !== "object") continue;
      const item = rawTopup as Record<string, unknown>;
      if (typeof item.userId !== "string") continue;
      topups[id] = {
        id,
        userId: item.userId,
        amount: Math.max(0, Math.floor(Number(item.amount) || 0)),
        status: (typeof item.status === "string" ? item.status : "pending") as WebTopup["status"],
        createdAt: Number(item.createdAt) || Date.now(),
        resolvedAt: item.resolvedAt === undefined ? undefined : Number(item.resolvedAt) || Date.now(),
      };
    }
  }
  const withdrawals: Record<string, WebWithdrawal> = {};
  if (value.withdrawals && typeof value.withdrawals === "object") {
    for (const [id, rawWithdrawal] of Object.entries(value.withdrawals as Record<string, unknown>)) {
      if (!rawWithdrawal || typeof rawWithdrawal !== "object") continue;
      const item = rawWithdrawal as Record<string, unknown>;
      if (typeof item.userId !== "string") continue;
      withdrawals[id] = {
        id,
        userId: item.userId,
        amount: Math.max(0, Math.floor(Number(item.amount) || 0)),
        status: (typeof item.status === "string" ? item.status : "pending") as WebWithdrawal["status"],
        createdAt: Number(item.createdAt) || Date.now(),
        resolvedAt: item.resolvedAt === undefined ? undefined : Number(item.resolvedAt) || Date.now(),
      };
    }
  }
  const processedPayments = Array.isArray(value.processedPayments)
    ? value.processedPayments.filter((item): item is string => typeof item === "string").slice(-MAX_PROCESSED)
    : [];
  return { version: 1, users, topups, withdrawals, processedPayments };
}

/** JSON persistence for Mini App wallets, stats, history and payments. */
export class WebAppStore {
  private state: WebAppState;

  constructor(
    private readonly filePath: string,
    private readonly now: () => number = Date.now,
  ) {
    this.state = this.load();
  }

  private load(): WebAppState {
    try {
      const raw = readFileSync(this.filePath, "utf8");
      return normalizeState(JSON.parse(raw));
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") {
        console.warn(`[webapp] failed to read ${this.filePath}:`, (err as Error).message);
      }
      return createEmptyState();
    }
  }

  private save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2), "utf8");
    renameSync(tmp, this.filePath);
  }

  private ensureUser(info: PublicUserInfo, initialBalance = 0): WebUser {
    let user = this.state.users[info.id];
    if (!user) {
      user = {
        id: info.id,
        chatId: info.chatId,
        username: info.username,
        firstName: info.firstName,
        lastName: info.lastName,
        avatarUrl: info.avatarUrl,
        balance: Math.max(0, Math.floor(initialBalance)),
        stats: {},
        history: [],
        createdAt: this.now(),
        updatedAt: this.now(),
      };
      this.state.users[info.id] = user;
      return user;
    }
    let changed = false;
    if (info.chatId && user.chatId !== info.chatId) {
      user.chatId = info.chatId;
      changed = true;
    }
    if (info.username !== undefined && user.username !== info.username) {
      user.username = info.username;
      changed = true;
    }
    if (info.firstName !== undefined && user.firstName !== info.firstName) {
      user.firstName = info.firstName;
      changed = true;
    }
    if (info.lastName !== undefined && user.lastName !== info.lastName) {
      user.lastName = info.lastName;
      changed = true;
    }
    if (info.avatarUrl !== undefined && user.avatarUrl !== info.avatarUrl) {
      user.avatarUrl = info.avatarUrl;
      changed = true;
    }
    if (changed) {
      user.updatedAt = this.now();
      this.save();
    }
    return user;
  }

  touchUser(info: PublicUserInfo, initialBalance = 0): WebUser {
    const user = this.ensureUser(info, initialBalance);
    this.save();
    return user;
  }

  getUser(userId: string): WebUser | undefined {
    return this.state.users[userId];
  }

  profile(userId: string): UserProfileSnapshot | null {
    const user = this.state.users[userId];
    if (!user) return null;
    const displayName =
      [user.firstName, user.lastName].filter(Boolean).join(" ") ||
      (user.username ? `@${user.username}` : "Игрок");
    return {
      id: user.id,
      username: user.username,
      displayName,
      avatarUrl: user.avatarUrl ?? null,
      balance: user.balance,
      stats: structuredClone(user.stats),
      history: structuredClone(user.history),
    };
  }

  balance(userId: string): number {
    return this.state.users[userId]?.balance ?? 0;
  }

  debit(userId: string, amount: number): boolean {
    const user = this.state.users[userId];
    const stake = Math.floor(amount);
    if (!user || stake <= 0 || user.balance < stake) return false;
    user.balance -= stake;
    user.updatedAt = this.now();
    this.save();
    return true;
  }

  credit(userId: string, amount: number): number {
    const user = this.state.users[userId];
    const value = Math.max(0, Math.floor(amount));
    if (!user) return 0;
    user.balance += value;
    user.updatedAt = this.now();
    this.save();
    return user.balance;
  }

  settleRound(
    userId: string,
    game: WebGameId,
    stake: number,
    payout: number,
    meta: { multiplier?: number; detail?: string } = {},
    alreadyDebited = false,
  ): SettledRound {
    const user = this.state.users[userId];
    if (!user) throw new Error("user not found");
    const safeStake = Math.max(0, Math.floor(stake));
    const safePayout = Math.max(0, Math.floor(payout));
    if (!alreadyDebited) {
      if (safeStake <= 0 || user.balance < safeStake) {
        throw new Error("insufficient balance");
      }
      user.balance -= safeStake;
    }
    user.balance += safePayout;
    const previous = user.stats[game] ?? { games: 0, stake: 0, payout: 0 };
    user.stats[game] = {
      games: previous.games + 1,
      stake: previous.stake + safeStake,
      payout: previous.payout + safePayout,
    };
    const entry: WebHistoryEntry = {
      id: `${this.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      game,
      stake: safeStake,
      payout: safePayout,
      multiplier: meta.multiplier,
      detail: meta.detail,
      at: this.now(),
    };
    user.history = [entry, ...user.history].slice(0, MAX_HISTORY);
    user.updatedAt = this.now();
    this.save();
    return { balance: user.balance, entry };
  }

  createTopup(id: string, userId: string, amount: number): WebTopup {
    const topup: WebTopup = {
      id,
      userId,
      amount: Math.max(0, Math.floor(amount)),
      status: "pending",
      createdAt: this.now(),
    };
    this.state.topups[id] = topup;
    this.save();
    return { ...topup };
  }

  getTopup(id: string): WebTopup | undefined {
    const topup = this.state.topups[id];
    return topup ? { ...topup } : undefined;
  }

  markTopupStatus(id: string, status: WebTopup["status"]): WebTopup | undefined {
    const topup = this.state.topups[id];
    if (!topup) return undefined;
    if (topup.status === status) return { ...topup };
    topup.status = status;
    if (status !== "pending") topup.resolvedAt = this.now();
    this.save();
    return { ...topup };
  }

  /** Credits a paid top-up exactly once. Returns the new balance (or null if unknown). */
  creditTopupOnce(paymentId: string, userId: string, amount: number): number | null {
    const user = this.state.users[userId];
    if (!user) return null;
    const topup = this.state.topups[paymentId];
    if (topup) {
      if (topup.status === "paid") return user.balance;
      topup.status = "paid";
      topup.resolvedAt = this.now();
    }
    if (this.state.processedPayments.includes(paymentId)) return user.balance;
    this.state.processedPayments.push(paymentId);
    if (this.state.processedPayments.length > MAX_PROCESSED) {
      this.state.processedPayments.splice(0, this.state.processedPayments.length - MAX_PROCESSED);
    }
    const credit = Math.max(0, Math.floor(topup?.amount ?? amount));
    user.balance += credit;
    user.updatedAt = this.now();
    this.save();
    return user.balance;
  }

  recordWithdrawal(id: string, userId: string, amount: number, status: WebWithdrawal["status"]): void {
    this.state.withdrawals[id] = {
      id,
      userId,
      amount: Math.max(0, Math.floor(amount)),
      status,
      createdAt: this.now(),
      resolvedAt: status === "pending" ? undefined : this.now(),
    };
    this.save();
  }
}
