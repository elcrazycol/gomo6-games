import { useEffect, useState } from "react";
import { BottomNav } from "@/components/Navigation";
import { AppHeader } from "@/components/AppHeader";
import { WalletSheet } from "@/components/WalletSheet";
import { useGameStore } from "@/state/store";
import { GAME_BY_ID, type GameId } from "@/data/games";
import { Lobby } from "@/screens/Lobby";
import { Profile } from "@/screens/Profile";
import { CrashGame } from "@/games/CrashGame";
import { PlinkoGame } from "@/games/PlinkoGame";
import { MinesGame } from "@/games/MinesGame";
import { TowerGame } from "@/games/TowerGame";
import { LimboGame } from "@/games/LimboGame";
import { DiceGame } from "@/games/DiceGame";
import { HiLoGame } from "@/games/HiLoGame";
import { BlackjackGame } from "@/games/BlackjackGame";
import { PokerGame } from "@/games/PokerGame";
import { BaccaratGame } from "@/games/BaccaratGame";
import type { AppView } from "@/types";

function viewFromHash(): AppView {
  const hash = window.location.hash.replace(/^#\/?/, "");
  if (hash === "profile") return { type: "profile" };
  if (hash.startsWith("game/")) {
    const id = hash.slice(5) as GameId;
    if (id in GAME_BY_ID) return { type: "game", gameId: id };
  }
  return { type: "lobby" };
}

function hashForView(view: AppView): string {
  if (view.type === "profile") return "#/profile";
  if (view.type === "game") return `#/game/${view.gameId}`;
  return "#/";
}

export default function App() {
  const [view, setView] = useState<AppView>(() => viewFromHash());
  const { ready, error, refresh } = useGameStore();

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    document.body.classList.toggle("is-game", view.type === "game");
  }, [view.type]);

  const navigate = (next: AppView) => {
    const hash = hashForView(next);
    if (window.location.hash !== hash) {
      window.history.pushState(null, "", hash);
    }
    setView(next);
    window.scrollTo({ top: 0 });
  };

  if (!ready) {
    return (
      <div className="app-state">
        <div className="app-state-card">
          <strong>{error ? "Не удалось подключиться" : "Загрузка"}</strong>
          {error ? <p>{error}</p> : null}
          {error ? (
            <button type="button" className="app-state-button" onClick={() => void refresh()}>
              Повторить
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (view.type === "game") {
    const onBack = () => navigate({ type: "lobby" });
    let screen = <CrashGame onBack={onBack} />;
    switch (view.gameId) {
      case "crash":
        screen = <CrashGame onBack={onBack} />;
        break;
      case "plinko":
        screen = <PlinkoGame onBack={onBack} />;
        break;
      case "mines":
        screen = <MinesGame onBack={onBack} />;
        break;
      case "tower":
        screen = <TowerGame onBack={onBack} />;
        break;
      case "limbo":
        screen = <LimboGame onBack={onBack} />;
        break;
      case "dice":
        screen = <DiceGame onBack={onBack} />;
        break;
      case "hilo":
        screen = <HiLoGame onBack={onBack} />;
        break;
      case "blackjack":
        screen = <BlackjackGame onBack={onBack} />;
        break;
      case "poker":
        screen = <PokerGame onBack={onBack} />;
        break;
      case "baccarat":
        screen = <BaccaratGame onBack={onBack} />;
        break;
    }
    return (
      <>
        {screen}
        <WalletSheet />
      </>
    );
  }

  return (
    <>
      <div className={`app-shell ${view.type === "profile" ? "is-profile" : ""}`}>
        <AppHeader
          onOpenProfile={() => navigate({ type: "profile" })}
          showAvatar={view.type === "lobby"}
        />
        {view.type === "lobby" ? (
          <Lobby onOpenGame={(gameId) => navigate({ type: "game", gameId })} />
        ) : (
          <Profile onOpenGame={(gameId) => navigate({ type: "game", gameId })} />
        )}
        <BottomNav view={view} onNavigate={navigate} />
      </div>
      <WalletSheet />
    </>
  );
}
