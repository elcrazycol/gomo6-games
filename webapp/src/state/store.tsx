import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { GAME_BY_ID, type GameId } from "@/data/games";
import { api, errorMessage } from "@/lib/api";
import { getGomoUser, isInsideGomo } from "@/lib/gomo";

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

export interface Identity {
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  insideGomo: boolean;
}

export type WalletMode = "topup" | "withdraw";

interface MeResponse {
  user: {
    id: string;
    username: string | null;
    displayName: string;
    avatarUrl: string | null;
  };
  balance: number;
  stats: Record<string, { games: number; stake: number; payout: number }>;
  history: Array<{
    id: string;
    game: string;
    stake: number;
    payout: number;
    multiplier?: number;
    detail?: string;
    at: number;
  }>;
  demo?: boolean;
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
  loading: boolean;
  ready: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  walletMode: WalletMode | null;
  openWallet: (mode: WalletMode) => void;
  closeWallet: () => void;
}

const GameStoreContext = createContext<GameStoreValue | null>(null);

const EMPTY_STATS: Partial<Record<GameId, GameStat>> = {};

function fallbackIdentity(): Identity {
  const gomoUser = getGomoUser();
  const username = gomoUser?.username ?? "player";
  return {
    displayName:
      [gomoUser?.first_name, gomoUser?.last_name].filter(Boolean).join(" ") ||
      (gomoUser?.username ? `@${gomoUser.username}` : "Игрок"),
    username,
    avatarUrl: gomoUser?.photo_url ?? null,
    insideGomo: isInsideGomo(),
  };
}

function parseMe(me: MeResponse): {
  balance: number;
  stats: Partial<Record<GameId, GameStat>>;
  history: HistoryEntry[];
  identity: Identity;
} {
  const stats: Partial<Record<GameId, GameStat>> = {};
  for (const [key, value] of Object.entries(me.stats ?? {})) {
    if (!(key in GAME_BY_ID) || !value) continue;
    stats[key as GameId] = {
      games: Math.max(0, Math.floor(Number(value.games) || 0)),
      stake: Math.max(0, Number(value.stake) || 0),
      payout: Math.max(0, Number(value.payout) || 0),
    };
  }
  const history: HistoryEntry[] = (me.history ?? [])
    .filter((entry) => entry && typeof entry.game === "string" && entry.game in GAME_BY_ID)
    .map((entry) => ({
      id: String(entry.id),
      game: entry.game as GameId,
      stake: Math.max(0, Math.floor(Number(entry.stake) || 0)),
      payout: Math.max(0, Math.floor(Number(entry.payout) || 0)),
      multiplier:
        entry.multiplier === undefined ? undefined : Number(entry.multiplier) || 0,
      detail: entry.detail,
      at: Number(entry.at) || Date.now(),
    }));
  return {
    balance: Math.max(0, Math.floor(Number(me.balance) || 0)),
    stats,
    history,
    identity: {
      displayName: me.user.displayName || "Игрок",
      username: me.user.username ?? "player",
      avatarUrl: me.user.avatarUrl ?? null,
      insideGomo: isInsideGomo(),
    },
  };
}

export function GameStoreProvider({ children }: { children: ReactNode }) {
  const [balance, setBalance] = useState(0);
  const [stats, setStats] = useState<Partial<Record<GameId, GameStat>>>(EMPTY_STATS);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [identity, setIdentity] = useState<Identity>(() => fallbackIdentity());
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [walletMode, setWalletMode] = useState<WalletMode | null>(null);

  const refresh = useCallback(async () => {
    try {
      const me = await api<MeResponse>("/me");
      const parsed = parseMe(me);
      setBalance(parsed.balance);
      setStats(parsed.stats);
      setHistory(parsed.history);
      setIdentity(parsed.identity);
      setReady(true);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const openWallet = useCallback((mode: WalletMode) => setWalletMode(mode), []);
  const closeWallet = useCallback(() => setWalletMode(null), []);

  const value = useMemo<GameStoreValue>(() => {
    const statsList = Object.values(stats).filter((stat): stat is GameStat => Boolean(stat));
    const totalGames = statsList.reduce((sum, stat) => sum + stat.games, 0);
    const totalStake = statsList.reduce((sum, stat) => sum + stat.stake, 0);
    const totalPayout = statsList.reduce((sum, stat) => sum + stat.payout, 0);
    return {
      balance,
      stats,
      history,
      identity,
      totalGames,
      totalStake,
      totalPayout,
      net: totalPayout - totalStake,
      rtp: totalStake > 0 ? totalPayout / totalStake : null,
      loading,
      ready,
      error,
      refresh,
      walletMode,
      openWallet,
      closeWallet,
    };
  }, [
    balance,
    stats,
    history,
    identity,
    loading,
    ready,
    error,
    refresh,
    walletMode,
    openWallet,
    closeWallet,
  ]);

  return <GameStoreContext.Provider value={value}>{children}</GameStoreContext.Provider>;
}

export function useGameStore(): GameStoreValue {
  const value = useContext(GameStoreContext);
  if (!value) throw new Error("useGameStore must be used inside GameStoreProvider");
  return value;
}
