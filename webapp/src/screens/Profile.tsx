import { useMemo } from "react";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icons";
import { formatInt, formatMult, formatPercent, formatSigned, plural, timeAgo } from "@/lib/format";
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
    rtp,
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
        stake: stat.stake,
        payout: stat.payout,
        net: stat.payout - stat.stake,
      };
    })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .sort((a, b) => b.games - a.games || b.stake - a.stake || a.meta.title.localeCompare(b.meta.title));
  }, [stats]);

  const maxGames = favorites[0]?.games ?? 1;
  const lastHistory = history.slice(0, 12);

  return (
    <main className="profile-screen">
      <section className="profile-head">
        <div className="profile-avatar-wrap">
          <Avatar
            name={identity.displayName}
            username={identity.username}
            url={identity.avatarUrl}
            size={92}
          />
          <span className="profile-avatar-badge">
            <Icon name="bolt" size={14} />
          </span>
        </div>
        <div className="profile-head-copy">
          <span className="profile-handle">@{identity.username}</span>
          <h1>{identity.displayName}</h1>
          <p>
            {identity.insideGomo ? "Профиль Gomo6" : "Локальный демо-профиль"} · баланс{" "}
            {formatInt(balance)} дропсов
          </p>
        </div>
        <button type="button" className="profile-reset" onClick={resetDemo} title="Сбросить демо-статистику">
          <Icon name="refresh" size={17} />
        </button>
      </section>

      <section className="stats-strip" aria-label="Статистика">
        <div className="stat-cell stat-cell-main">
          <span>Игр сыграно</span>
          <strong>{formatInt(totalGames)}</strong>
        </div>
        <div className="stat-cell">
          <span>Ставок на</span>
          <strong>{formatInt(totalStake)}</strong>
        </div>
        <div className="stat-cell">
          <span>Выплачено</span>
          <strong>{formatInt(totalPayout)}</strong>
        </div>
        <div className={`stat-cell ${net > 0 ? "is-win" : net < 0 ? "is-loss" : ""}`}>
          <span>Профит</span>
          <strong>{formatSigned(net)}</strong>
        </div>
      </section>
      <div className="stats-meta">
        <span>
          Средняя ставка: <b>{totalGames ? formatInt(totalStake / totalGames) : "—"}</b>
        </span>
        <span>
          Фактический RTP: <b>{formatPercent(rtp)}</b>
        </span>
        <span>
          Любимых игр: <b>{favorites.length}</b>
        </span>
      </div>

      <section className="profile-section">
        <header className="profile-section-head">
          <div>
            <span className="section-kicker">чаще всего играешь</span>
            <h2>Любимые игры</h2>
          </div>
          <span className="profile-section-note">игры / профит</span>
        </header>

        {favorites.length === 0 ? (
          <div className="empty-panel">
            <strong>Пока пусто</strong>
            <p>Сыграй пару раундов — здесь появятся твои любимые столы и графики.</p>
            <button type="button" className="text-link" onClick={() => onOpenGame("crash")}>
              Начать с Краша
              <Icon name="arrowRight" size={14} />
            </button>
          </div>
        ) : (
          <div className="favorite-list">
            {favorites.slice(0, 5).map((item, index) => (
              <button
                key={item.meta.id}
                type="button"
                className="favorite-row"
                style={{ ["--game-accent" as string]: item.meta.accent }}
                onClick={() => onOpenGame(item.meta.id)}
              >
                <span className={`favorite-rank ${index === 0 ? "is-top" : ""}`}>{index + 1}</span>
                <span className="favorite-main">
                  <span className="favorite-title">
                    <strong>{item.meta.title}</strong>
                    <span>
                      {item.games} {plural(item.games, ["игра", "игры", "игр"])}
                    </span>
                  </span>
                  <span className="favorite-bar">
                    <span style={{ width: `${Math.max(8, (item.games / maxGames) * 100)}%` }} />
                  </span>
                </span>
                <span className={`favorite-net ${item.net > 0 ? "is-win" : item.net < 0 ? "is-loss" : ""}`}>
                  {formatSigned(item.net)}
                </span>
              </button>
            ))}
            {favorites.length > 5 ? (
              <p className="favorite-more">И ещё {favorites.length - 5} {plural(favorites.length - 5, ["игра", "игры", "игр"])}</p>
            ) : null}
          </div>
        )}
      </section>

      <section className="profile-section">
        <header className="profile-section-head">
          <div>
            <span className="section-kicker">последние раунды</span>
            <h2>История</h2>
          </div>
          <span className="profile-section-note">ставка / результат</span>
        </header>

        {lastHistory.length === 0 ? (
          <div className="empty-panel">
            <strong>История пуста</strong>
            <p>Каждая ставка появится здесь: игра, время, множитель и итог раунда.</p>
          </div>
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
                    <span>
                      {timeAgo(entry.at)}
                      {entry.detail ? ` · ${entry.detail}` : ""}
                    </span>
                  </span>
                  <span className="history-stake">{formatInt(entry.stake)}</span>
                  <span className={`history-result ${tone}`}>
                    <strong>{profit > 0 ? formatSigned(profit) : formatSigned(profit)}</strong>
                    {entry.multiplier ? <small>{formatMult(entry.multiplier)}</small> : null}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="profile-foot">
        <button type="button" className="profile-topup" onClick={() => topUpDemo()}>
          <Icon name="plus" size={16} />
          Пополнить демо-баланс на 1 000
        </button>
        <p>
          {identity.insideGomo
            ? "Открыто внутри Gomo6. Демо-ставки и история хранятся на этом устройстве."
            : "Это демо-версия Web App. Ставки и история хранятся локально в браузере."}
        </p>
      </section>
    </main>
  );
}
