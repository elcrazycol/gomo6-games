import type { GameId } from "@/data/games";

export type AppView =
  | { type: "lobby" }
  | { type: "profile" }
  | { type: "game"; gameId: GameId };
