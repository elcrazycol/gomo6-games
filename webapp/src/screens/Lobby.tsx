import { useMemo, useState } from "react";
import { CATEGORY_LABELS, GAMES, type GameCategory, type GameId } from "@/data/games";
import { Avatar } from "@/components/Avatar";
import { CrashHero } from "@/components/CrashHero";
import { GameArt } from "@/components/GameArt";
import { Icon, LogoMark } from "@/components/Icons";
import { BalanceBadge } from "@/components/ui";
import { haptic } from "@/lib/gomo";
import { useGameStore } from "@/state/store";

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
  const { balance, identity, topUpDemo } = useGameStore();
  const [filter, setFilter] = useState<Filter>("all");
  const games = useMemo(() => {
    if (filter === "all") return GAMES;
    return GAMES.filter((game) => game.category === (filter as GameCategory));
  }, [filter]);

  return (
    <main className="lobby">
      <section className="hero">
        <div className="hero-top">
          <div className="hero-brand">
            <LogoMark size={30} />
            <span>G6 Games</span>
          </div>
          <div className="hero-account">
            <BalanceBadge balance={balance} onTopUp={() => topUpDemo()} />
            <button
              type="button"
              className="hero-avatar"
              onClick={onOpenProfile}
              aria-label="Профиль"
            >
              <Avatar
                name={identity.displayName}
                username={identity.username}
                url={identity.avatarUrl}
                size={36}
              />
            </button>
          </div>
        </div>

        <div className="hero-body">
          <div className="hero-copy">
            <span className="hero-kicker">Ракета · до ×250</span>
            <h1>Краш</h1>
            <p className="hero-tagline">Успей забрать до взрыва</p>
            <p className="hero-text">
              Множитель растёт с каждой секундой. Забирай выплату, пока ракета
              не взорвалась — или ставка сгорит.
            </p>
            <button
              type="button"
              className="hero-cta"
              onClick={() => {
                haptic("tap");
                onOpenGame("crash");
              }}
            >
              <span>Играть</span>
              <Icon name="arrowRight" size={18} />
            </button>
          </div>
          <CrashHero />
        </div>
      </section>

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
