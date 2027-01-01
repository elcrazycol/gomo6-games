import { GAMES, type GameId } from "@/data/games";
import { GameArt } from "@/components/GameArt";
import { haptic } from "@/lib/gomo";

export function Lobby({ onOpenGame }: { onOpenGame: (gameId: GameId) => void }) {
  return (
    <main className="lobby">
      <div className="game-grid">
        {GAMES.map((game) => (
          <button
            key={game.id}
            type="button"
            className="game-card"
            style={{ ["--tile-bg" as string]: game.accent }}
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
