import { useCallback, useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useGameStore } from "./store";

/**
 * If a player leaves a stateful round before finishing, the server must
 * forfeit that round so the debited stake is recorded as lost.
 */
export function useAbandonGuard(_gameId?: string) {
  const { refresh } = useGameStore();
  const activeRound = useRef<string | null>(null);

  const markActive = useCallback((roundId: string) => {
    activeRound.current = roundId;
  }, []);

  const clearActive = useCallback(() => {
    activeRound.current = null;
  }, []);

  useEffect(() => {
    return () => {
      const roundId = activeRound.current;
      if (!roundId) return;
      activeRound.current = null;
      void api("/abandon", { roundId })
        .then(() => refresh())
        .catch(() => undefined);
    };
  }, [refresh]);

  return { markActive, clearActive };
}
