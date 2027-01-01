import { useEffect, useState } from "react";
import { BottomNav, TopBar } from "@/components/Navigation";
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

  if (view.type === "game") {
    const onBack = () => navigate({ type: "lobby" });
    switch (view.gameId) {
      case "crash":
        return <CrashGame onBack={onBack} />;
      case "plinko":
        return <PlinkoGame onBack={onBack} />;
      case "mines":
        return <MinesGame onBack={onBack} />;
      case "tower":
        return <TowerGame onBack={onBack} />;
      case "limbo":
        return <LimboGame onBack={onBack} />;
      case "dice":
        return <DiceGame onBack={onBack} />;
      case "hilo":
        return <HiLoGame onBack={onBack} />;
      case "blackjack":
        return <BlackjackGame onBack={onBack} />;
      case "poker":
        return <PokerGame onBack={onBack} />;
      case "baccarat":
        return <BaccaratGame onBack={onBack} />;
    }
  }

  return (
    <div className="app-shell">
      <TopBar view={view} onNavigate={navigate} />
      {view.type === "lobby" ? (
        <Lobby
          onOpenGame={(gameId) => navigate({ type: "game", gameId })}
          onOpenProfile={() => navigate({ type: "profile" })}
        />
      ) : (
        <Profile onOpenGame={(gameId) => navigate({ type: "game", gameId })} />
      )}
      <BottomNav view={view} onNavigate={navigate} />
    </div>
  );
}
