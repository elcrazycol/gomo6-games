import { useCallback, useEffect, useRef } from "react";
import type { GameId } from "@/data/games";
import { useGameStore } from "./store";

/**
 * If a player leaves a round in progress, the debited stake must still count
 * as a lost round in stats/history instead of silently disappearing.
 */
export function useAbandonGuard(gameId: GameId) {
  const { settleRound } = useGameStore();
  const pendingStake = useRef<number | null>(null);

  const markActive = useCallback((stake: number) => {
    pendingStake.current = stake;
  }, []);

  const clearActive = useCallback(() => {
    pendingStake.current = null;
  }, []);

  useEffect(() => {
    return () => {
      const stake = pendingStake.current;
      if (stake !== null) {
        pendingStake.current = null;
        settleRound(gameId, stake, 0, { detail: "раунд прерван" });
      }
    };
  }, [gameId, settleRound]);

  return { markActive, clearActive };
}
