import { Icon } from "./Icons";
import type { AppView } from "@/types";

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
        <Icon name="grid" size={19} />
        <span>Игры</span>
      </button>
      <button
        type="button"
        className={`bottom-nav-item ${view.type === "profile" ? "is-active" : ""}`}
        onClick={() => onNavigate({ type: "profile" })}
      >
        <Icon name="user" size={19} />
        <span>Профиль</span>
      </button>
    </nav>
  );
}
