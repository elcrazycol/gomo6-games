import { useMemo, useState } from "react";
import { CATEGORY_LABELS, GAMES, type GameCategory, type GameId } from "@/data/games";
import { CrashHero } from "@/components/CrashHero";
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
      <section className="hero">
        <div className="hero-copy">
          <span className="hero-kicker">Ракета · до ×250</span>
          <h1>
            Краш
            <span>успей забрать</span>
          </h1>
          <p>
            Множитель растёт с каждой секундой. Жми «Забрать» до взрыва — или
            смотри, как ставка сгорает.
          </p>
          <button
            type="button"
            className="hero-cta"
            onClick={() => {
              haptic("tap");
              onOpenGame("crash");
            }}
          >
            <span>Запустить ракету</span>
            <Icon name="arrowRight" size={18} />
          </button>
        </div>
        <CrashHero />
        <span className="hero-index" aria-hidden="true">
          01
        </span>
      </section>

      <section className="catalog">
        <header className="section-head">
          <div>
            <span className="section-kicker">10 игр · RTP 98%</span>
            <h2>Выбирай стол</h2>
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
              className={`game-card ${game.id === "crash" ? "is-wide" : ""}`}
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
                  <Icon name="arrowRight" size={17} />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <footer className="lobby-footer">
        <span>G6 GAMES · демо-режим</span>
        <button type="button" onClick={onOpenProfile}>
          Профиль и статистика
          <Icon name="arrowRight" size={14} />
        </button>
      </footer>
    </main>
  );
}
