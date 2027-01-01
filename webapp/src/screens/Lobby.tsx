import { useState } from "react";
import { GAMES, type GameCategory, type GameId } from "@/data/games";
import { GameArt } from "@/components/GameArt";
import { haptic } from "@/lib/gomo";

const FILTERS: Array<{ id: GameCategory | "all"; label: string }> = [
  { id: "all", label: "Все" },
  { id: "multipliers", label: "Множители" },
  { id: "grid", label: "Поле" },
  { id: "cards", label: "Карты" },
  { id: "live", label: "В эфире" },
];

export function Lobby({ onOpenGame }: { onOpenGame: (gameId: GameId) => void }) {
  const [category, setCategory] = useState<GameCategory | "all">("all");
  const visibleGames = category === "all" ? GAMES : GAMES.filter((game) => game.category === category);

  return (
    <main className="lobby">
      <div className="lobby-filters" role="group" aria-label="Категории игр">
        {FILTERS.map((filter) => (
          <button
            key={filter.id}
            type="button"
            className={`filter-chip ${category === filter.id ? "is-active" : ""}`}
            onClick={() => {
              haptic("select");
              setCategory(filter.id);
            }}
          >
            {filter.label}
          </button>
        ))}
      </div>

      <div className="game-grid">
        {visibleGames.map((game) => (
          <button
            key={game.id}
            type="button"
            className={`game-card game-card-${game.id}`}
            onClick={() => {
              haptic("tap");
              onOpenGame(game.id);
            }}
          >
            <span className="game-card-art">
              <GameArt game={game.id} />
            </span>
            <span className="game-card-title">{game.title}</span>
          </button>
        ))}
      </div>
    </main>
  );
}
