import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { GAME_BY_ID, type GameId } from "@/data/games";
import { getGomoUser, isInsideGomo } from "@/lib/gomo";

const STORAGE_KEY = "g6_games_web_demo_v3";
const START_BALANCE = 1000;

export interface GameStat {
  games: number;
  stake: number;
  payout: number;
}

export interface HistoryEntry {
  id: string;
  game: GameId;
  stake: number;
  payout: number;
  multiplier?: number;
  detail?: string;
  at: number;
}

interface PersistedState {
  balance: number;
  stats: Partial<Record<GameId, GameStat>>;
  history: HistoryEntry[];
}

export interface Identity {
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  insideGomo: boolean;
}

interface GameStoreValue {
  balance: number;
  stats: Partial<Record<GameId, GameStat>>;
  history: HistoryEntry[];
  identity: Identity;
  totalGames: number;
  totalStake: number;
  totalPayout: number;
  net: number;
  rtp: number | null;
  beginRound: (stake: number) => boolean;
  settleRound: (
    gameId: GameId,
    stake: number,
    payout: number,
    options?: { multiplier?: number; detail?: string },
  ) => void;
  topUpDemo: (amount?: number) => void;
  resetDemo: () => void;
}

const GameStoreContext = createContext<GameStoreValue | null>(null);

function loadState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) throw new Error("empty");
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (!parsed || typeof parsed.balance !== "number" || !Number.isFinite(parsed.balance)) {
      throw new Error("bad state");
    }
    const stats: Partial<Record<GameId, GameStat>> = {};
    if (parsed.stats && typeof parsed.stats === "object") {
      for (const [key, value] of Object.entries(parsed.stats)) {
        if (!(key in GAME_BY_ID) || !value || typeof value !== "object") continue;
        const rawStat = value as Partial<GameStat>;
        stats[key as GameId] = {
          games: Math.max(0, Number(rawStat.games) || 0),
          stake: Math.max(0, Number(rawStat.stake) || 0),
          payout: Math.max(0, Number(rawStat.payout) || 0),
        };
      }
    }
    const history = Array.isArray(parsed.history)
      ? parsed.history
          .filter(
            (entry): entry is HistoryEntry =>
              Boolean(entry) &&
              typeof entry === "object" &&
              typeof (entry as HistoryEntry).game === "string" &&
              (entry as HistoryEntry).game in GAME_BY_ID,
          )
          .slice(0, 60)
      : [];
    return { balance: Math.max(0, Math.floor(parsed.balance)), stats, history };
  } catch {
    return { balance: START_BALANCE, stats: {}, history: [] };
  }
}

function persist(state: PersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage may be unavailable */
  }
}

function makeRoundId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function GameStoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PersistedState>(() => loadState());
  const [identity, setIdentity] = useState<Identity>(() => {
    const gomoUser = getGomoUser();
    const username = gomoUser?.username ?? "guest";
    const displayName =
      [gomoUser?.first_name, gomoUser?.last_name].filter(Boolean).join(" ") ||
      (gomoUser?.username ? `@${gomoUser.username}` : "Гость");
    return {
      displayName,
      username,
      avatarUrl: gomoUser?.photo_url ?? null,
      insideGomo: isInsideGomo(),
    };
  });

  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    persist(state);
  }, [state]);

  // When Gomo6 SDK finishes hydrating, re-read the user identity.
  useEffect(() => {
    const gomoUser = getGomoUser();
    if (!gomoUser) return;
    const username = gomoUser.username ?? "player";
    setIdentity({
      displayName:
        [gomoUser.first_name, gomoUser.last_name].filter(Boolean).join(" ") ||
        `@${username}`,
      username,
      avatarUrl: gomoUser.photo_url ?? null,
      insideGomo: isInsideGomo(),
    });
  }, []);

  const beginRound = useCallback((stake: number): boolean => {
    const amount = Math.max(0, Math.floor(stake));
    if (amount <= 0 || stateRef.current.balance < amount) return false;
    setState((current) => {
      if (current.balance < amount) return current;
      return { ...current, balance: current.balance - amount };
    });
    return true;
  }, []);

  const settleRound = useCallback(
    (
      gameId: GameId,
      stake: number,
      payout: number,
      options: { multiplier?: number; detail?: string } = {},
    ) => {
      const safeStake = Math.max(0, Math.floor(stake));
      const safePayout = Math.max(0, Math.floor(payout));
      setState((current) => {
        const previous = current.stats[gameId] ?? { games: 0, stake: 0, payout: 0 };
        const entry: HistoryEntry = {
          id: makeRoundId(),
          game: gameId,
          stake: safeStake,
          payout: safePayout,
          multiplier: options.multiplier,
          detail: options.detail,
          at: Date.now(),
        };
        return {
          balance: current.balance + safePayout,
          stats: {
            ...current.stats,
            [gameId]: {
              games: previous.games + 1,
              stake: previous.stake + safeStake,
              payout: previous.payout + safePayout,
            },
          },
          history: [entry, ...current.history].slice(0, 60),
        };
      });
    },
    [],
  );

  const topUpDemo = useCallback((amount = 1000) => {
    setState((current) => ({ ...current, balance: current.balance + amount }));
  }, []);

  const resetDemo = useCallback(() => {
    setState({ balance: START_BALANCE, stats: {}, history: [] });
  }, []);

  const value = useMemo<GameStoreValue>(() => {
    const statsList = Object.values(state.stats).filter(
      (stat): stat is GameStat => Boolean(stat),
    );
    const totalGames = statsList.reduce((sum, stat) => sum + stat.games, 0);
    const totalStake = statsList.reduce((sum, stat) => sum + stat.stake, 0);
    const totalPayout = statsList.reduce((sum, stat) => sum + stat.payout, 0);
    return {
      balance: state.balance,
      stats: state.stats,
      history: state.history,
      identity,
      totalGames,
      totalStake,
      totalPayout,
      net: totalPayout - totalStake,
      rtp: totalStake > 0 ? totalPayout / totalStake : null,
      beginRound,
      settleRound,
      topUpDemo,
      resetDemo,
    };
  }, [state, identity, beginRound, settleRound, topUpDemo, resetDemo]);

  return <GameStoreContext.Provider value={value}>{children}</GameStoreContext.Provider>;
}

export function useGameStore(): GameStoreValue {
  const value = useContext(GameStoreContext);
  if (!value) throw new Error("useGameStore must be used inside GameStoreProvider");
  return value;
}
