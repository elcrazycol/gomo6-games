import type { ReactNode } from "react";
import { GAME_BY_ID, type GameId } from "@/data/games";
import { useGameStore } from "@/state/store";
import { Icon } from "./Icons";
import { BalanceBadge } from "./ui";

export function GameShell({
  gameId,
  onBack,
  children,
}: {
  gameId: GameId;
  onBack: () => void;
  children: ReactNode;
}) {
  const meta = GAME_BY_ID[gameId];
  const { balance, openWallet } = useGameStore();
  return (
    <div className={`game-screen game-${gameId}`} style={{ ["--game-accent" as string]: meta.accent }}>
      <header className="game-header">
        <button type="button" className="icon-button" onClick={onBack} aria-label="Назад в лобби">
          <Icon name="arrowLeft" size={20} />
        </button>
        <div className="game-header-title">
          <span>{meta.kicker}</span>
          <h2>{meta.title}</h2>
        </div>
        <BalanceBadge balance={balance} onTopUp={() => openWallet("topup")} compact />
      </header>
      <div className="game-content">{children}</div>
    </div>
  );
}

export function BetDock({ children }: { children: ReactNode }) {
  return <div className="bet-dock">{children}</div>;
}
