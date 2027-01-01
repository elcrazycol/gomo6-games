import { useGameStore } from "@/state/store";
import { Avatar } from "./Avatar";
import { Icon, LogoMark } from "./Icons";
import { BalanceBadge } from "./ui";
import type { AppView } from "@/types";

export function TopBar({
  view,
  onNavigate,
}: {
  view: AppView;
  onNavigate: (view: AppView) => void;
}) {
  const { balance, identity, topUpDemo } = useGameStore();
  return (
    <header className="topbar">
      <button type="button" className="brand" onClick={() => onNavigate({ type: "lobby" })}>
        <LogoMark size={32} />
        <span className="brand-text">
          <strong>games</strong>
          <span>club</span>
        </span>
      </button>

      <nav className="top-tabs" aria-label="Навигация">
        <button
          type="button"
          className={`top-tab ${view.type === "lobby" ? "is-active" : ""}`}
          onClick={() => onNavigate({ type: "lobby" })}
        >
          Игры
        </button>
        <button
          type="button"
          className={`top-tab ${view.type === "profile" ? "is-active" : ""}`}
          onClick={() => onNavigate({ type: "profile" })}
        >
          Профиль
        </button>
      </nav>

      <div className="topbar-right">
        <BalanceBadge balance={balance} onTopUp={() => topUpDemo()} />
        <button
          type="button"
          className="avatar-button"
          onClick={() => onNavigate({ type: "profile" })}
          aria-label="Профиль"
        >
          <Avatar
            name={identity.displayName}
            username={identity.username}
            url={identity.avatarUrl}
            size={34}
          />
        </button>
      </div>
    </header>
  );
}

export function BottomNav({
  view,
  onNavigate,
}: {
  view: AppView;
  onNavigate: (view: AppView) => void;
}) {
  return (
    <nav className="bottom-nav" aria-label="Навигация">
      <button
        type="button"
        className={`bottom-nav-item ${view.type === "lobby" ? "is-active" : ""}`}
        onClick={() => onNavigate({ type: "lobby" })}
      >
        <Icon name="grid" size={20} />
        <span>Игры</span>
      </button>
      <button
        type="button"
        className={`bottom-nav-item ${view.type === "profile" ? "is-active" : ""}`}
        onClick={() => onNavigate({ type: "profile" })}
      >
        <Icon name="user" size={20} />
        <span>Профиль</span>
      </button>
    </nav>
  );
}
