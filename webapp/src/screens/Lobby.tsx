import { useMemo, useState } from "react";
import { CATEGORY_LABELS, GAMES, type GameCategory, type GameId } from "@/data/games";
import { GameArt } from "@/components/GameArt";
import { Icon } from "@/components/Icons";
import { haptic } from "@/lib/gomo";

type Filter = "all" | "cards" | "multipliers" | "grid";

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: "all", label: "Все" },
  { value: "cards", label: "Карты" },
  { value: "multipliers", label: "Множители" },
  { value: "grid", label: "Поле" },
];

export function Lobby({
  onOpenGame,
  onOpenProfile,
}: {
  onOpenGame: (gameId: GameId) => void;
  onOpenProfile: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const games = useMemo(() => {
    if (filter === "all") return GAMES;
    return GAMES.filter((game) => game.category === (filter as GameCategory));
  }, [filter]);

  return (
    <main className="lobby">
      <section className="catalog">
        <header className="section-head">
          <div>
            <span className="section-kicker">10 игр · RTP 98%</span>
            <h2>Выбирай игру</h2>
          </div>
          <div className="filter-row" role="group" aria-label="Категории игр">
            {FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`filter-chip ${filter === item.value ? "is-active" : ""}`}
                onClick={() => {
                  haptic("select");
                  setFilter(item.value);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </header>

        <div className="game-grid">
          {games.map((game) => (
            <button
              key={game.id}
              type="button"
              className="game-card"
              style={{ ["--game-accent" as string]: game.accent }}
              onClick={() => {
                haptic("tap");
                onOpenGame(game.id);
              }}
            >
              <div className="game-card-top">
                <span className="game-card-kicker">{game.kicker}</span>
                <span className="game-card-cat">{CATEGORY_LABELS[game.category]}</span>
              </div>
              <div className="game-card-art">
                <GameArt game={game.id} />
              </div>
              <div className="game-card-bottom">
                <div>
                  <h3>{game.title}</h3>
                  <p>{game.description}</p>
                </div>
                <span className="game-card-arrow">
                  <Icon name="arrowRight" size={16} />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <footer className="lobby-footer">
        <span>G6 Games · демо-режим</span>
        <button type="button" onClick={onOpenProfile}>
          Профиль и статистика
          <Icon name="arrowRight" size={14} />
        </button>
      </footer>
    </main>
  );
}
