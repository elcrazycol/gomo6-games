import { randomBytes, randomUUID } from "node:crypto";
import { validateWebAppInitData, type Bot, type BotDropsPayment, type WebAppInitData } from "@gomo6/bot";
import type { GamesConfig } from "../config";
import type { PnlRecorder } from "../core/ledger";
import type { Card } from "../games/deck";
import {
  dealBaccarat,
  settleBaccarat,
  type BaccaratBet,
  type BaccaratRound,
  type BaccaratSettlement,
} from "../games/baccarat/engine";
import { createShoe } from "../games/deck";
import {
  dealerShouldHit,
  handTotal,
  isBlackjack,
  settleRound as settleBlackjackRound,
  type RoundResult,
  type Settlement as BlackjackSettlement,
} from "../games/blackjack/engine";
import {
  crashMultiplierAt,
  crashPayout,
  crashPoint,
  crashTimeMs,
} from "../games/crash/engine";
import { settleDice, rollDice, type DiceChoice, type DiceSettlement } from "../games/dice/engine";
import {
  getHiLoOdds,
  resolveHiLoGuess,
  type HiLoChoice,
  type HiLoGuessResult,
} from "../games/hilo/engine";
import {
  LIMBO_TARGETS,
  limboPayout,
  limboRoll,
  limboWin,
} from "../games/limbo/engine";
import {
  MINE_PRESETS,
  MINES_CELLS,
  minesMultiplier,
  minesPayout,
  placeMines,
} from "../games/mines/engine";
import {
  PLINKO_BUCKETS,
  generatePlinkoPath,
  isPlinkoRisk,
  pathBucket,
  plinkoMultiplier,
  plinkoPayout,
  type PlinkoRisk,
} from "../games/plinko/engine";
import {
  drawDealerCards,
  settlePoker,
  type PokerSettlement,
} from "../games/poker/engine";
import {
  generateTower,
  isTowerPresetKey,
  towerMultiplier,
  towerPayout,
  towerPreset,
  type TowerPresetKey,
} from "../games/tower/engine";
import type { WebAppConfig } from "../config";
import { WebAppStore, type PublicUserInfo, type WebGameId } from "./store";

const DEFAULT_WEBAPP_CONFIG: WebAppConfig = {
  port: 3000,
  origin: "https://g6-games.wtfchan.lol",
  url: "https://g6-games.wtfchan.lol/",
  dataPath: "data/webapp.json",
  demo: false,
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface WebSession {
  userId: string;
  chatId: string;
  user: PublicUserInfo;
  demo: boolean;
}

interface CrashSession {
  id: string;
  userId: string;
  stake: number;
  crashPoint: number;
  startedAt: number;
  settled: boolean;
  result?: { won: boolean; multiplier: number; payout: number };
}

interface MinesSession {
  id: string;
  userId: string;
  stake: number;
  mines: number;
  mineSet: number[];
  opened: number[];
  settled: boolean;
}

interface TowerSession {
  id: string;
  userId: string;
  stake: number;
  presetKey: TowerPresetKey;
  trapMap: number[][];
  opened: number[];
  settled: boolean;
}

interface HiLoSession {
  id: string;
  userId: string;
  stake: number;
  shoe: Card[];
  current: Card;
  multiplier: number;
  streak: number;
  settled: boolean;
}

interface BlackjackSession {
  id: string;
  userId: string;
  stake: number;
  shoe: Card[];
  player: Card[];
  dealer: Card[];
  settled: boolean;
}

interface PokerSession {
  id: string;
  userId: string;
  stake: number;
  shoe: Card[];
  player: Card[];
  dealer: Card[];
  settled: boolean;
}

const MAX_STAKE = 100_000;
const MIN_STAKE = 1;
const MAX_PLINKO_BALLS = 50;
const ALLOWED_BALL_COUNTS = new Set([1, 5, 10, 25, 50]);

function secureRng(): number {
  return randomBytes(4).readUInt32BE(0) / 0x1_0000_0000;
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function parseStake(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) throw new ApiError(400, "Некорректная ставка");
  const stake = Math.floor(n);
  if (stake < MIN_STAKE || stake > MAX_STAKE) throw new ApiError(400, "Некорректная ставка");
  return stake;
}

function parseAmount(value: unknown, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) throw new ApiError(400, "Некорректная сумма");
  const amount = Math.floor(n);
  if (amount < min || amount > max) {
    throw new ApiError(400, `Сумма должна быть от ${min} до ${max} дропсов`);
  }
  return amount;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseInitPayload(payload: unknown): Record<string, unknown> {
  if (isRecord(payload)) return payload;
  if (typeof payload === "string") {
    try {
      const parsed = JSON.parse(payload) as unknown;
      return isRecord(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

interface TokenSession {
  userId: string;
  expiresAt: number;
}

export class WebAppService {
  readonly store: WebAppStore;
  private readonly webapp: WebAppConfig;
  private readonly rtp: number;
  private readonly rng: () => number;
  private readonly crashSessions = new Map<string, CrashSession>();
  private readonly minesSessions = new Map<string, MinesSession>();
  private readonly towerSessions = new Map<string, TowerSession>();
  private readonly hiloSessions = new Map<string, HiLoSession>();
  private readonly blackjackSessions = new Map<string, BlackjackSession>();
  private readonly pokerSessions = new Map<string, PokerSession>();
  private readonly sessionTokens = new Map<string, TokenSession>();

  constructor(
    private readonly bot: Bot,
    private readonly config: GamesConfig,
    private readonly ledger: PnlRecorder,
    store?: WebAppStore,
    rng: () => number = secureRng,
  ) {
    this.webapp = config.webapp ?? DEFAULT_WEBAPP_CONFIG;
    this.rtp = config.rtp || 0.98;
    this.rng = rng;
    this.store = store ?? new WebAppStore(this.webapp.dataPath);
  }

  get webappConfig(): WebAppConfig {
    return this.webapp;
  }

  private sessionFromStore(userId: string): WebSession | null {
    const stored = this.store.getUser(userId);
    if (!stored) return null;
    const user: PublicUserInfo = {
      id: stored.id,
      chatId: stored.chatId,
      username: stored.username,
      firstName: stored.firstName,
      lastName: stored.lastName,
      avatarUrl: stored.avatarUrl,
    };
    const demo = this.webapp.demo && userId === "demo-user";
    return { userId: stored.id, chatId: stored.chatId, user, demo };
  }

  private createToken(userId: string): string {
    const token = randomBytes(32).toString("hex");
    this.sessionTokens.set(token, { userId, expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000 });
    return token;
  }

  /** Creates/updates a user from trusted bot context (used for magic-link /app login). */
  createLoginToken(info: PublicUserInfo): string {
    this.store.touchUser(info, 0);
    return this.createToken(info.id);
  }

  /** Exchanges a fresh signed initData for a long-lived API session token. */
  issueSessionToken(initData: string | undefined): { token: string } {
    const session = this.authenticate(initData);
    if (!session.demo) {
      // Real Gomo6 user was just validated and touched in the store.
    }
    return { token: this.createToken(session.userId) };
  }

  authenticate(initData: string | undefined, sessionToken?: string): WebSession {
    if (sessionToken) {
      const record = this.sessionTokens.get(sessionToken);
      if (record && record.expiresAt > Date.now()) {
        const session = this.sessionFromStore(record.userId);
        if (session) return session;
      }
      this.sessionTokens.delete(sessionToken);
    }
    if (this.webapp.demo && !initData) {
      const demoInfo: PublicUserInfo = {
        id: "demo-user",
        chatId: "demo-chat",
        username: "demo",
        firstName: "Гость",
      };
      const hadUser = Boolean(this.store.getUser("demo-user"));
      this.store.touchUser(demoInfo, hadUser ? 0 : 1000);
      return { userId: demoInfo.id, chatId: demoInfo.chatId, user: demoInfo, demo: true };
    }
    if (!initData) throw new ApiError(401, "Откройте игру через Gomo6");
    let data: WebAppInitData;
    try {
      data = validateWebAppInitData(initData, this.config.token, {
        expectedOrigin: this.webapp.origin || undefined,
        maxAgeSeconds: 900,
      });
    } catch {
      throw new ApiError(401, "Сессия истекла — перезапустите приложение");
    }
    const rawUser = data.user;
    if (!rawUser || !rawUser.id) throw new ApiError(401, "Не удалось определить игрока");
    const chatId = typeof data.chat_instance === "string" ? data.chat_instance : "";
    if (!chatId) throw new ApiError(401, "Не удалось определить чат Gomo6");
    const info: PublicUserInfo = {
      id: String(rawUser.id),
      chatId,
      username: rawUser.username,
      firstName: rawUser.first_name,
      lastName: rawUser.last_name,
      avatarUrl: rawUser.photo_url,
    };
    this.store.touchUser(info, 0);
    return { userId: info.id, chatId, user: info, demo: false };
  }

  private requireBalance(userId: string, amount: number): void {
    if (this.store.balance(userId) < amount) {
      throw new ApiError(400, "Не хватает дропсов — пополните баланс");
    }
  }

  private debitStake(userId: string, stake: number): void {
    if (!this.store.debit(userId, stake)) {
      throw new ApiError(400, "Не хватает дропсов — пополните баланс");
    }
  }

  private recordLedger(
    userId: string,
    game: WebGameId,
    roundId: string,
    stake: number,
    payout: number,
  ): void {
    try {
      this.ledger.recordStake(game, stake, `${roundId}:stake`, userId);
      if (payout > 0) {
        this.ledger.recordPayout(game, payout, `${roundId}:payout`, userId);
      }
    } catch (err) {
      console.warn("[webapp] ledger record failed:", (err as Error).message);
    }
  }

  private settleImmediate(
    userId: string,
    game: WebGameId,
    roundId: string,
    stake: number,
    payout: number,
    meta: { multiplier?: number; detail?: string },
  ): number {
    let result;
    try {
      result = this.store.settleRound(userId, game, stake, payout, meta, false);
    } catch (err) {
      if ((err as Error).message === "insufficient balance") {
        throw new ApiError(400, "Не хватает дропсов — пополните баланс");
      }
      throw err;
    }
    this.recordLedger(userId, game, roundId, stake, payout);
    return result.balance;
  }

  private settleSessionRound(
    userId: string,
    game: WebGameId,
    roundId: string,
    stake: number,
    payout: number,
    meta: { multiplier?: number; detail?: string },
  ): number {
    let result;
    try {
      result = this.store.settleRound(userId, game, stake, payout, meta, true);
    } catch (err) {
      if ((err as Error).message === "insufficient balance") {
        throw new ApiError(400, "Не хватает дропсов — пополните баланс");
      }
      throw err;
    }
    this.recordLedger(userId, game, roundId, stake, payout);
    return result.balance;
  }

  // ------------------------------ profile & wallet ------------------------------

  me(session: WebSession) {
    const profile = this.store.profile(session.userId);
    if (!profile) throw new ApiError(404, "Профиль не найден");
    return {
      user: {
        id: profile.id,
        username: profile.username ?? null,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl ?? null,
      },
      balance: profile.balance,
      stats: profile.stats,
      history: profile.history,
      demo: session.demo,
    };
  }

  async createTopup(session: WebSession, rawAmount: unknown, standalone = false) {
    const amount = parseAmount(rawAmount, 10, 100_000);
    if (session.demo) {
      const balance = this.store.credit(session.userId, amount);
      return { demo: true, paymentId: null, amount, status: "paid", balance };
    }
    const payment = await this.bot.createDropsPayment({
      chat_id: session.chatId,
      amount,
      description: `Пополнение G6 Games на ${amount} дропсов`,
      payload: { source: "g6-webapp", kind: "topup", userId: session.userId, amount },
      idempotency_key: `webapp:topup:${session.userId}:${Date.now()}:${randomUUID().slice(0, 8)}`,
      expires_in: Math.min(this.config.paymentTtlSeconds || 600, 900),
    });
    this.store.createTopup(payment.id, session.userId, amount);
    if (standalone) {
      try {
        await this.bot.sendMessage({
          chat_id: session.chatId,
          text: `Пополнение G6 Games на ${amount} дропсов`,
          reply_markup: {
            inline_keyboard: [
              [{ text: `Оплатить ${amount} дропсов`, drops_payment_id: payment.id }],
            ],
          },
        });
      } catch (err) {
        console.warn("[webapp] failed to send topup button:", (err as Error).message);
      }
    }
    return { demo: false, paymentId: payment.id, amount, status: payment.status };
  }

  async getTopupStatus(session: WebSession, paymentId: string) {
    const topup = this.store.getTopup(paymentId);
    if (!topup || topup.userId !== session.userId) {
      throw new ApiError(404, "Платёж не найден");
    }
    if (session.demo) {
      return { status: "paid", balance: this.store.balance(session.userId) };
    }
    if (topup.status === "paid") {
      return { status: "paid", balance: this.store.balance(session.userId) };
    }
    let payment: BotDropsPayment;
    try {
      payment = await this.bot.getDropsPayment({ payment_id: paymentId });
    } catch {
      return { status: topup.status, balance: this.store.balance(session.userId) };
    }
    return this.applyPaymentStatus(payment, session.userId);
  }

  async handleDropsPayment(payment: BotDropsPayment): Promise<void> {
    const payload = parseInitPayload(payment.payload);
    const topup = this.store.getTopup(payment.id);
    if (!topup && payload.kind !== "topup" && payload.source !== "g6-webapp") return;
    const userId = topup?.userId ?? (typeof payload.userId === "string" ? payload.userId : "");
    if (!userId) return;
    this.applyPaymentStatus(payment, userId);
  }

  private applyPaymentStatus(payment: BotDropsPayment, userId: string) {
    const status = payment.status;
    if (status === "paid") {
      const topup = this.store.getTopup(payment.id);
      const amount = topup?.amount ?? Math.max(0, Math.floor(Number(payment.amount) || 0));
      const balance = this.store.creditTopupOnce(payment.id, userId, amount);
      return { status: "paid", balance: balance ?? this.store.balance(userId) };
    }
    if (status === "declined" || status === "expired" || status === "cancelled") {
      this.store.markTopupStatus(payment.id, status);
      return { status, balance: this.store.balance(userId) };
    }
    return { status: payment.status, balance: this.store.balance(userId) };
  }

  async withdraw(session: WebSession, rawAmount: unknown) {
    const amount = parseAmount(rawAmount, 10, MAX_STAKE);
    this.requireBalance(session.userId, amount);
    if (!this.store.debit(session.userId, amount)) {
      throw new ApiError(400, "Не хватает дропсов");
    }
    if (session.demo) {
      return { balance: this.store.balance(session.userId), payoutId: null, demo: true };
    }
    const withdrawalId = `webapp:withdraw:${session.userId}:${Date.now()}:${randomUUID().slice(0, 8)}`;
    this.store.recordWithdrawal(withdrawalId, session.userId, amount, "pending");
    try {
      const payout = await this.bot.transferDrops({
        chat_id: session.chatId,
        amount,
        description: "Вывод из G6 Games",
        idempotency_key: withdrawalId,
      });
      this.store.recordWithdrawal(withdrawalId, session.userId, amount, "paid");
      return { balance: this.store.balance(session.userId), payoutId: payout.id };
    } catch (err) {
      this.store.credit(session.userId, amount);
      this.store.recordWithdrawal(withdrawalId, session.userId, amount, "failed");
      console.warn("[webapp] withdraw failed:", (err as Error).message);
      throw new ApiError(400, "Не удалось вывести дропсы — попробуйте позже");
    }
  }

  // ------------------------------ stateless games ------------------------------

  playDice(session: WebSession, body: Record<string, unknown>) {
    const stake = parseStake(body.stake);
    const choice = body.choice;
    if (choice !== "low" && choice !== "seven" && choice !== "high") {
      throw new ApiError(400, "Некорректный выбор");
    }
    const dice = rollDice(this.rng);
    const outcome = settleDice(choice as DiceChoice, dice, stake, this.rtp);
    const roundId = randomUUID();
    const balance = this.settleImmediate(session.userId, "dice", roundId, stake, outcome.payout, {
      multiplier: outcome.multiplier,
      detail: `${dice[0]} + ${dice[1]} = ${outcome.sum}`,
    });
    return { dice, outcome, balance };
  }

  playLimbo(session: WebSession, body: Record<string, unknown>) {
    const stake = parseStake(body.stake);
    const target = Number(body.target);
    if (!LIMBO_TARGETS.includes(target as (typeof LIMBO_TARGETS)[number])) {
      throw new ApiError(400, "Некорректная цель");
    }
    const roll = limboRoll(this.rtp, this.rng);
    const win = limboWin(target, roll);
    const payout = limboPayout(stake, target, roll);
    const roundId = randomUUID();
    const balance = this.settleImmediate(session.userId, "limbo", roundId, stake, payout, {
      multiplier: win ? target : 0,
      detail: `цель ${target} · выпало ${roll.toFixed(2)}`,
    });
    return { roll, win, payout, balance };
  }

  dealBaccarat(session: WebSession, body: Record<string, unknown>) {
    const stake = parseStake(body.stake);
    const bet = body.bet;
    if (bet !== "player" && bet !== "banker" && bet !== "tie") {
      throw new ApiError(400, "Некорректная ставка");
    }
    const shoe = createShoe(8, this.rng);
    const round = dealBaccarat(shoe);
    const outcome = settleBaccarat(bet as BaccaratBet, round.result, stake);
    const roundId = randomUUID();
    const balance = this.settleImmediate(session.userId, "baccarat", roundId, stake, outcome.payout, {
      multiplier: outcome.payout > 0 ? outcome.payout / stake : 0,
      detail: `${round.result === "player" ? "игрок" : round.result === "banker" ? "банкир" : "ничья"} · ставка на ${bet}`,
    });
    return {
      round: round as BaccaratRound,
      outcome: outcome as BaccaratSettlement,
      balance,
    };
  }

  dropPlinko(session: WebSession, body: Record<string, unknown>) {
    const stake = parseStake(body.stake);
    const risk = body.risk;
    if (!isPlinkoRisk(risk)) throw new ApiError(400, "Некорректный риск");
    const rawCount = Number(body.count ?? 1);
    const count = Number.isInteger(rawCount) && ALLOWED_BALL_COUNTS.has(rawCount) ? rawCount : 1;
    if (count > MAX_PLINKO_BALLS) throw new ApiError(400, "Слишком много шариков");
    const totalStake = stake * count;
    this.requireBalance(session.userId, totalStake);
    const balls = Array.from({ length: count }, () => {
      const path = generatePlinkoPath(this.rng);
      const bucket = pathBucket(path);
      const mult = plinkoMultiplier(risk as PlinkoRisk, bucket, this.rtp);
      const payout = plinkoPayout(stake, risk as PlinkoRisk, bucket, this.rtp);
      return { path, bucket, mult, payout };
    });
    const totalPayout = balls.reduce((sum, ball) => sum + ball.payout, 0);
    const roundId = randomUUID();
    const balance = this.settleImmediate(session.userId, "plinko", roundId, totalStake, totalPayout, {
      multiplier: totalStake > 0 ? totalPayout / totalStake : 0,
      detail: `${count} шариков · ${risk} риск`,
    });
    return {
      balls,
      totalStake,
      totalPayout,
      buckets: PLINKO_BUCKETS,
      balance,
    };
  }

  // ------------------------------ crash ------------------------------

  startCrash(session: WebSession, body: Record<string, unknown>) {
    const stake = parseStake(body.stake);
    this.debitStake(session.userId, stake);
    const roundId = randomUUID();
    const cp = crashPoint(this.rtp, this.rng);
    const startedAt = Date.now();
    this.crashSessions.set(roundId, {
      id: roundId,
      userId: session.userId,
      stake,
      crashPoint: cp,
      startedAt,
      settled: false,
    });
    this.pruneCrashSessions();
    return {
      roundId,
      startedAt,
      serverNow: Date.now(),
      balance: this.store.balance(session.userId),
    };
  }

  private pruneCrashSessions(): void {
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const [id, round] of this.crashSessions) {
      if (round.settled && round.startedAt < cutoff) this.crashSessions.delete(id);
      else if (!round.settled && round.startedAt < cutoff) this.crashSessions.delete(id);
    }
  }

  private getCrashRound(session: WebSession, roundId: string): CrashSession {
    const round = this.crashSessions.get(roundId);
    if (!round || round.userId !== session.userId) throw new ApiError(404, "Раунд не найден");
    return round;
  }

  private settleCrash(
    round: CrashSession,
    won: boolean,
    multiplier: number,
    payout: number,
  ): number {
    if (round.settled) return this.store.balance(round.userId);
    round.settled = true;
    round.result = { won, multiplier, payout };
    return this.settleSessionRound(
      round.userId,
      "crash",
      round.id,
      round.stake,
      payout,
      {
        multiplier,
        detail: won ? `кэшаут на ×${multiplier.toFixed(2)}` : `краш на ×${round.crashPoint.toFixed(2)}`,
      },
    );
  }

  crashState(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    const round = this.getCrashRound(session, roundId);
    const now = Date.now();
    const elapsed = now - round.startedAt;
    if (!round.settled && elapsed >= crashTimeMs(round.crashPoint)) {
      const balance = this.settleCrash(round, false, round.crashPoint, 0);
      return {
        status: "crashed",
        crashPoint: round.crashPoint,
        multiplier: round.crashPoint,
        payout: 0,
        balance,
      };
    }
    if (round.settled && round.result) {
      return {
        status: round.result.won ? "cashed" : "crashed",
        crashPoint: round.crashPoint,
        multiplier: round.result.multiplier,
        payout: round.result.payout,
        balance: this.store.balance(round.userId),
      };
    }
    return { status: "flying", serverNow: now };
  }

  crashCashout(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    const round = this.getCrashRound(session, roundId);
    const now = Date.now();
    const elapsed = now - round.startedAt;
    if (round.settled && round.result) {
      return {
        won: round.result.won,
        crashed: !round.result.won,
        multiplier: round.result.multiplier,
        payout: round.result.payout,
        crashPoint: round.crashPoint,
        balance: this.store.balance(round.userId),
      };
    }
    if (elapsed >= crashTimeMs(round.crashPoint)) {
      const balance = this.settleCrash(round, false, round.crashPoint, 0);
      return {
        won: false,
        crashed: true,
        multiplier: round.crashPoint,
        payout: 0,
        crashPoint: round.crashPoint,
        balance,
      };
    }
    const multiplier = Math.max(1, Math.min(round.crashPoint, crashMultiplierAt(elapsed)));
    const payout = Math.max(1, crashPayout(round.stake, multiplier));
    const balance = this.settleCrash(round, true, multiplier, payout);
    return {
      won: true,
      crashed: false,
      multiplier,
      payout,
      crashPoint: round.crashPoint,
      balance,
    };
  }

  // ------------------------------ mines ------------------------------

  startMines(session: WebSession, body: Record<string, unknown>) {
    const stake = parseStake(body.stake);
    const mines = Number(body.mines);
    if (!MINE_PRESETS.includes(mines as (typeof MINE_PRESETS)[number])) {
      throw new ApiError(400, "Некорректное число мин");
    }
    this.debitStake(session.userId, stake);
    const roundId = randomUUID();
    const mineSet = placeMines(mines, this.rng);
    this.minesSessions.set(roundId, {
      id: roundId,
      userId: session.userId,
      stake,
      mines,
      mineSet,
      opened: [],
      settled: false,
    });
    return {
      roundId,
      mines,
      opened: [],
      multiplier: 1,
      payout: 0,
      balance: this.store.balance(session.userId),
    };
  }

  private getMinesRound(session: WebSession, roundId: string): MinesSession {
    const round = this.minesSessions.get(roundId);
    if (!round || round.userId !== session.userId) throw new ApiError(404, "Раунд не найден");
    if (round.settled) throw new ApiError(400, "Раунд уже завершён");
    return round;
  }

  openMinesCell(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    const round = this.getMinesRound(session, roundId);
    const cell = Number(body.cell);
    if (!Number.isInteger(cell) || cell < 0 || cell >= MINES_CELLS) {
      throw new ApiError(400, "Некорректная клетка");
    }
    if (round.opened.includes(cell)) throw new ApiError(400, "Клетка уже открыта");
    if (round.mineSet.includes(cell)) {
      round.settled = true;
      const balance = this.settleSessionRound(round.userId, "mines", round.id, round.stake, 0, {
        detail: `мина на ${round.mines} из 25`,
      });
      this.minesSessions.delete(round.id);
      return {
        hit: true,
        cell,
        mines: round.mineSet,
        opened: round.opened,
        settled: true,
        payout: 0,
        multiplier: 0,
        balance,
      };
    }
    round.opened.push(cell);
    const safeCount = MINES_CELLS - round.mines;
    if (round.opened.length >= safeCount) {
      const multiplier = minesMultiplier(round.mines, round.opened.length, this.rtp);
      const payout = minesPayout(round.stake, round.mines, round.opened.length, this.rtp);
      round.settled = true;
      const balance = this.settleSessionRound(round.userId, "mines", round.id, round.stake, payout, {
        multiplier,
        detail: "поле очищено",
      });
      this.minesSessions.delete(round.id);
      return {
        hit: false,
        cell,
        opened: round.opened,
        settled: true,
        payout,
        multiplier,
        balance,
      };
    }
    return {
      hit: false,
      cell,
      opened: round.opened,
      settled: false,
      payout: minesPayout(round.stake, round.mines, round.opened.length, this.rtp),
      multiplier: minesMultiplier(round.mines, round.opened.length, this.rtp),
      balance: this.store.balance(round.userId),
    };
  }

  cashoutMines(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    const round = this.getMinesRound(session, roundId);
    if (round.opened.length === 0) throw new ApiError(400, "Сначала откройте клетку");
    const multiplier = minesMultiplier(round.mines, round.opened.length, this.rtp);
    const payout = minesPayout(round.stake, round.mines, round.opened.length, this.rtp);
    round.settled = true;
    const balance = this.settleSessionRound(round.userId, "mines", round.id, round.stake, payout, {
      multiplier,
      detail: `${round.opened.length} клеток · ${round.mines} мин`,
    });
    this.minesSessions.delete(round.id);
    return { payout, multiplier, balance };
  }

  // ------------------------------ tower ------------------------------

  startTower(session: WebSession, body: Record<string, unknown>) {
    const stake = parseStake(body.stake);
    const presetKey = body.preset;
    if (!isTowerPresetKey(presetKey)) throw new ApiError(400, "Некорректная сложность");
    this.debitStake(session.userId, stake);
    const roundId = randomUUID();
    const preset = towerPreset(presetKey);
    const trapMap = generateTower(presetKey, this.rng);
    this.towerSessions.set(roundId, {
      id: roundId,
      userId: session.userId,
      stake,
      presetKey,
      trapMap,
      opened: [],
      settled: false,
    });
    return {
      roundId,
      presetKey,
      floors: preset.floors,
      doors: preset.doors,
      traps: preset.traps,
      opened: [],
      multiplier: 1,
      payout: 0,
      balance: this.store.balance(session.userId),
    };
  }

  private getTowerRound(session: WebSession, roundId: string): TowerSession {
    const round = this.towerSessions.get(roundId);
    if (!round || round.userId !== session.userId) throw new ApiError(404, "Раунд не найден");
    if (round.settled) throw new ApiError(400, "Раунд уже завершён");
    return round;
  }

  stepTower(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    const round = this.getTowerRound(session, roundId);
    const preset = towerPreset(round.presetKey);
    const door = Number(body.door);
    const floor = round.opened.length;
    if (floor >= preset.floors) throw new ApiError(400, "Башня уже пройдена");
    if (!Number.isInteger(door) || door < 0 || door >= preset.doors) {
      throw new ApiError(400, "Некорректная дверь");
    }
    const floorTraps = round.trapMap[floor] ?? [];
    if (floorTraps.includes(door)) {
      round.settled = true;
      const balance = this.settleSessionRound(round.userId, "tower", round.id, round.stake, 0, {
        detail: `ловушка на этаже ${floor + 1}`,
      });
      this.towerSessions.delete(round.id);
      return {
        hit: true,
        floor,
        door,
        traps: round.trapMap,
        opened: round.opened,
        settled: true,
        payout: 0,
        multiplier: 0,
        balance,
      };
    }
    round.opened.push(door);
    if (round.opened.length >= preset.floors) {
      const multiplier = towerMultiplier(preset, round.opened.length, this.rtp);
      const payout = towerPayout(round.stake, preset, round.opened.length, this.rtp);
      round.settled = true;
      const balance = this.settleSessionRound(round.userId, "tower", round.id, round.stake, payout, {
        multiplier,
        detail: "башня пройдена",
      });
      this.towerSessions.delete(round.id);
      return {
        hit: false,
        floor,
        door,
        opened: round.opened,
        settled: true,
        payout,
        multiplier,
        balance,
      };
    }
    return {
      hit: false,
      floor,
      door,
      opened: round.opened,
      settled: false,
      payout: towerPayout(round.stake, preset, round.opened.length, this.rtp),
      multiplier: towerMultiplier(preset, round.opened.length, this.rtp),
      balance: this.store.balance(round.userId),
    };
  }

  cashoutTower(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    const round = this.getTowerRound(session, roundId);
    if (round.opened.length === 0) throw new ApiError(400, "Сначала выберите дверь");
    const preset = towerPreset(round.presetKey);
    const multiplier = towerMultiplier(preset, round.opened.length, this.rtp);
    const payout = towerPayout(round.stake, preset, round.opened.length, this.rtp);
    round.settled = true;
    const balance = this.settleSessionRound(round.userId, "tower", round.id, round.stake, payout, {
      multiplier,
      detail: `этаж ${round.opened.length} из ${preset.floors}`,
    });
    this.towerSessions.delete(round.id);
    return { payout, multiplier, balance };
  }

  // ------------------------------ hilo ------------------------------

  startHiLo(session: WebSession, body: Record<string, unknown>) {
    const stake = parseStake(body.stake);
    this.debitStake(session.userId, stake);
    const roundId = randomUUID();
    const shoe = createShoe(6, this.rng);
    const current = shoe.pop() as Card;
    this.hiloSessions.set(roundId, {
      id: roundId,
      userId: session.userId,
      stake,
      shoe,
      current,
      multiplier: 1,
      streak: 0,
      settled: false,
    });
    return {
      roundId,
      card: current,
      multiplier: 1,
      streak: 0,
      odds: getHiLoOdds(shoe, current, this.rtp),
      balance: this.store.balance(session.userId),
    };
  }

  private getHiLoRound(session: WebSession, roundId: string): HiLoSession {
    const round = this.hiloSessions.get(roundId);
    if (!round || round.userId !== session.userId) throw new ApiError(404, "Раунд не найден");
    if (round.settled) throw new ApiError(400, "Раунд уже завершён");
    return round;
  }

  guessHiLo(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    const round = this.getHiLoRound(session, roundId);
    const choice = body.choice;
    if (choice !== "higher" && choice !== "lower") throw new ApiError(400, "Некорректный выбор");
    const odds = getHiLoOdds(round.shoe, round.current, this.rtp);
    const option = odds[choice as HiLoChoice];
    if (!option || round.shoe.length === 0) throw new ApiError(400, "Нет доступного хода");
    const next = round.shoe.pop() as Card;
    const result = resolveHiLoGuess(choice as HiLoChoice, round.current, next);
    const previous = round.current;
    round.current = next;
    if (result === "win") {
      round.multiplier *= option.multiplier;
      round.streak += 1;
      return {
        result: result as HiLoGuessResult,
        previous,
        card: next,
        multiplier: round.multiplier,
        streak: round.streak,
        odds: getHiLoOdds(round.shoe, round.current, this.rtp),
        payout: Math.floor(round.stake * round.multiplier + 1e-9),
        settled: false,
        balance: this.store.balance(round.userId),
      };
    }
    round.settled = true;
    const balance = this.settleSessionRound(round.userId, "hilo", round.id, round.stake, 0, {
      detail: result === "tie" ? "равная карта" : "неверная догадка",
    });
    this.hiloSessions.delete(round.id);
    return {
      result: result as HiLoGuessResult,
      previous,
      card: next,
      multiplier: 0,
      streak: 0,
      odds: null,
      payout: 0,
      settled: true,
      balance,
    };
  }

  cashoutHiLo(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    const round = this.getHiLoRound(session, roundId);
    if (round.streak <= 0) throw new ApiError(400, "Ещё нет выигрыша для забора");
    const payout = Math.floor(round.stake * round.multiplier + 1e-9);
    round.settled = true;
    const balance = this.settleSessionRound(round.userId, "hilo", round.id, round.stake, payout, {
      multiplier: round.multiplier,
      detail: `${round.streak} ${round.streak === 1 ? "верная догадка" : "верных догадок"}`,
    });
    this.hiloSessions.delete(round.id);
    return { payout, multiplier: round.multiplier, streak: round.streak, balance };
  }

  // ------------------------------ blackjack ------------------------------

  private finishBlackjack(round: BlackjackSession, balanceBase?: number) {
    while (dealerShouldHit(round.dealer)) round.dealer.push(round.shoe.pop() as Card);
    const outcome: BlackjackSettlement = settleBlackjackRound(round.player, round.dealer, round.stake);
    round.settled = true;
    const balance =
      balanceBase ??
      this.settleSessionRound(round.userId, "blackjack", round.id, round.stake, outcome.payout, {
        multiplier: outcome.payout > 0 ? outcome.payout / round.stake : 0,
        detail: outcome.result,
      });
    return { outcome, balance };
  }

  dealBlackjack(session: WebSession, body: Record<string, unknown>) {
    const stake = parseStake(body.stake);
    this.debitStake(session.userId, stake);
    const roundId = randomUUID();
    const shoe = createShoe(6, this.rng);
    const player = [shoe.pop() as Card, shoe.pop() as Card];
    const dealer = [shoe.pop() as Card, shoe.pop() as Card];
    const round: BlackjackSession = {
      id: roundId,
      userId: session.userId,
      stake,
      shoe,
      player,
      dealer,
      settled: false,
    };
    if (isBlackjack(player) || isBlackjack(dealer)) {
      const { outcome, balance } = this.finishBlackjack(round);
      this.blackjackSessions.set(roundId, round);
      return {
        roundId,
        player,
        dealerUp: dealer[0],
        dealerHidden: 1,
        playing: false,
        dealer,
        outcome,
        balance,
      };
    }
    this.blackjackSessions.set(roundId, round);
    return {
      roundId,
      player,
      dealerUp: dealer[0],
      dealerHidden: 1,
      playing: true,
      balance: this.store.balance(session.userId),
    };
  }

  private getBlackjackRound(session: WebSession, roundId: string): BlackjackSession {
    const round = this.blackjackSessions.get(roundId);
    if (!round || round.userId !== session.userId) throw new ApiError(404, "Раунд не найден");
    if (round.settled) throw new ApiError(400, "Раунд уже завершён");
    return round;
  }

  hitBlackjack(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    const round = this.getBlackjackRound(session, roundId);
    const card = round.shoe.pop() as Card;
    round.player.push(card);
    const total = handTotal(round.player);
    if (total > 21 || total === 21) {
      round.settled = true;
      const { outcome, balance } = this.finishBlackjack(round);
      this.blackjackSessions.delete(round.id);
      return {
        card,
        player: round.player,
        total,
        playing: false,
        dealer: round.dealer,
        outcome,
        balance,
      };
    }
    return {
      card,
      player: round.player,
      total,
      playing: true,
      balance: this.store.balance(round.userId),
    };
  }

  standBlackjack(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    const round = this.getBlackjackRound(session, roundId);
    round.settled = true;
    const { outcome, balance } = this.finishBlackjack(round);
    this.blackjackSessions.delete(round.id);
    return { player: round.player, dealer: round.dealer, outcome, balance };
  }

  // ------------------------------ poker ------------------------------

  dealPoker(session: WebSession, body: Record<string, unknown>) {
    const stake = parseStake(body.stake);
    this.debitStake(session.userId, stake);
    const roundId = randomUUID();
    const shoe = createShoe(1, this.rng);
    const player: Card[] = [];
    const dealer: Card[] = [];
    for (let i = 0; i < 5; i++) {
      player.push(shoe.pop() as Card);
      dealer.push(shoe.pop() as Card);
    }
    this.pokerSessions.set(roundId, {
      id: roundId,
      userId: session.userId,
      stake,
      shoe,
      player,
      dealer,
      settled: false,
    });
    return {
      roundId,
      player,
      dealerUp: dealer[0],
      dealerHidden: 4,
      balance: this.store.balance(session.userId),
    };
  }

  private getPokerRound(session: WebSession, roundId: string): PokerSession {
    const round = this.pokerSessions.get(roundId);
    if (!round || round.userId !== session.userId) throw new ApiError(404, "Раунд не найден");
    if (round.settled) throw new ApiError(400, "Раунд уже завершён");
    return round;
  }

  drawPoker(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    const round = this.getPokerRound(session, roundId);
    const rawHolds = body.holds;
    if (!Array.isArray(rawHolds) || rawHolds.length !== 5) {
      throw new ApiError(400, "Некорректный выбор карт");
    }
    const holds = rawHolds.map((value) => Boolean(value));
    const nextPlayer = round.player.map((card, index) =>
      holds[index] ? card : (round.shoe.pop() as Card),
    );
    const nextDealer = drawDealerCards(round.dealer, round.shoe);
    const outcome: PokerSettlement = settlePoker(nextPlayer, nextDealer, round.stake);
    round.settled = true;
    const balance = this.settleSessionRound(round.userId, "poker", round.id, round.stake, outcome.payout, {
      multiplier: outcome.result === "win" ? outcome.multiplier : outcome.result === "push" ? 1 : 0,
      detail: `${outcome.playerHand.category} vs ${outcome.dealerHand.category}`,
    });
    this.pokerSessions.delete(round.id);
    return { player: nextPlayer, dealer: nextDealer, outcome, balance };
  }

  // ------------------------------ abandon ------------------------------

  abandon(session: WebSession, body: Record<string, unknown>) {
    const roundId = typeof body.roundId === "string" ? body.roundId : "";
    if (!roundId) throw new ApiError(400, "Не указан раунд");
    const crash = this.crashSessions.get(roundId);
    if (crash && crash.userId === session.userId && !crash.settled) {
      const balance = this.settleCrash(crash, false, crash.crashPoint, 0);
      return { balance };
    }
    const mines = this.minesSessions.get(roundId);
    if (mines && mines.userId === session.userId && !mines.settled) {
      mines.settled = true;
      const balance = this.settleSessionRound(mines.userId, "mines", mines.id, mines.stake, 0, {
        detail: "раунд прерван",
      });
      this.minesSessions.delete(roundId);
      return { balance };
    }
    const tower = this.towerSessions.get(roundId);
    if (tower && tower.userId === session.userId && !tower.settled) {
      tower.settled = true;
      const balance = this.settleSessionRound(tower.userId, "tower", tower.id, tower.stake, 0, {
        detail: "раунд прерван",
      });
      this.towerSessions.delete(roundId);
      return { balance };
    }
    const hilo = this.hiloSessions.get(roundId);
    if (hilo && hilo.userId === session.userId && !hilo.settled) {
      hilo.settled = true;
      const balance = this.settleSessionRound(hilo.userId, "hilo", hilo.id, hilo.stake, 0, {
        detail: "раунд прерван",
      });
      this.hiloSessions.delete(roundId);
      return { balance };
    }
    const bj = this.blackjackSessions.get(roundId);
    if (bj && bj.userId === session.userId && !bj.settled) {
      bj.settled = true;
      const balance = this.settleSessionRound(bj.userId, "blackjack", bj.id, bj.stake, 0, {
        detail: "раунд прерван",
      });
      this.blackjackSessions.delete(roundId);
      return { balance };
    }
    const poker = this.pokerSessions.get(roundId);
    if (poker && poker.userId === session.userId && !poker.settled) {
      poker.settled = true;
      const balance = this.settleSessionRound(poker.userId, "poker", poker.id, poker.stake, 0, {
        detail: "раунд прерван",
      });
      this.pokerSessions.delete(roundId);
      return { balance };
    }
    return { balance: this.store.balance(session.userId) };
  }
}

export function resolveWebAppConfig(config: GamesConfig): WebAppConfig {
  return config.webapp ?? DEFAULT_WEBAPP_CONFIG;
}
