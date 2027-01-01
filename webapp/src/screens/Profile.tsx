import { useMemo } from "react";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icons";
import { formatInt, formatMult, formatDrops, formatSigned, formatSignedDrops, plural, timeAgo } from "@/lib/format";
import { GAME_BY_ID, GAMES, type GameId } from "@/data/games";
import { useGameStore } from "@/state/store";

export function Profile({ onOpenGame }: { onOpenGame: (gameId: GameId) => void }) {
  const {
    identity,
    balance,
    stats,
    history,
    totalGames,
    totalStake,
    totalPayout,
    net,
    topUpDemo,
    resetDemo,
  } = useGameStore();

  const favorites = useMemo(() => {
    return GAMES.map((meta) => {
      const stat = stats[meta.id];
      if (!stat || stat.games <= 0) return null;
      return {
        meta,
        games: stat.games,
        net: stat.payout - stat.stake,
      };
    })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .sort((a, b) => b.games - a.games || a.meta.title.localeCompare(b.meta.title));
  }, [stats]);

  const maxGames = favorites[0]?.games ?? 1;
  const lastHistory = history.slice(0, 10);

  return (
    <main className="profile-screen">
      <section className="profile-head">
        <Avatar
          name={identity.displayName}
          username={identity.username}
          url={identity.avatarUrl}
          size={76}
        />
        <div className="profile-head-copy">
          <h1>{identity.displayName}</h1>
          <span>@{identity.username} · {formatInt(balance)} {plural(balance, ["дропс", "дропса", "дропсов"])}</span>
        </div>
        <button type="button" className="profile-reset" onClick={resetDemo} aria-label="Сбросить">
          <Icon name="refresh" size={16} />
        </button>
      </section>

      <section className="stats-strip">
        <div className="stat-cell">
          <span>Игры</span>
          <strong>{formatInt(totalGames)}</strong>
        </div>
        <div className="stat-cell">
          <span>Ставки</span>
          <strong>{formatInt(totalStake)}</strong>
        </div>
        <div className="stat-cell">
          <span>Выплаты</span>
          <strong>{formatInt(totalPayout)}</strong>
        </div>
        <div className={`stat-cell ${net > 0 ? "is-win" : net < 0 ? "is-loss" : ""}`}>
          <span>Профит</span>
          <strong>{formatSigned(net)}</strong>
        </div>
      </section>

      <section className="profile-section">
        <h2>Любимые</h2>
        {favorites.length === 0 ? (
          <p className="empty-line">Пока пусто</p>
        ) : (
          <div className="favorite-list">
            {favorites.slice(0, 5).map((item, index) => (
              <button
                key={item.meta.id}
                type="button"
                className="favorite-row"
                onClick={() => onOpenGame(item.meta.id)}
              >
                <span className={`favorite-rank ${index === 0 ? "is-top" : ""}`}>{index + 1}</span>
                <span className="favorite-main">
                  <span className="favorite-title">
                    <strong>{item.meta.title}</strong>
                    <span>{item.games} {plural(item.games, ["игра", "игры", "игр"])}</span>
                  </span>
                  <span className="favorite-bar">
                    <span style={{ width: `${Math.max(6, (item.games / maxGames) * 100)}%` }} />
                  </span>
                </span>
                <span className={`favorite-net ${item.net > 0 ? "is-win" : item.net < 0 ? "is-loss" : ""}`}>
                  {formatSigned(item.net)}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="profile-section">
        <h2>История</h2>
        {lastHistory.length === 0 ? (
          <p className="empty-line">Пока пусто</p>
        ) : (
          <div className="history-list">
            {lastHistory.map((entry) => {
              const meta = GAME_BY_ID[entry.game];
              const profit = entry.payout - entry.stake;
              const tone = profit > 0 ? "is-win" : profit < 0 ? "is-loss" : "is-push";
              return (
                <button
                  key={entry.id}
                  type="button"
                  className="history-row"
                  onClick={() => onOpenGame(entry.game)}
                >
                  <span className="history-dot" style={{ background: meta.accent }} />
                  <span className="history-main">
                    <strong>{meta.title}</strong>
                    <span>{timeAgo(entry.at)}{entry.multiplier ? ` · ${formatMult(entry.multiplier)}` : ""}</span>
                  </span>
                  <span className="history-stake">{formatInt(entry.stake)}</span>
                  <span className={`history-result ${tone}`}>{formatSignedDrops(profit)}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="profile-foot">
        <button type="button" className="profile-topup" onClick={() => topUpDemo()}>
          <Icon name="plus" size={15} />
          Пополнить на {formatDrops(1000)}
        </button>
      </section>
    </main>
  );
}
