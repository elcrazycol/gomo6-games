import { Avatar } from "./Avatar";
import { BalanceBadge } from "./ui";
import { useGameStore } from "@/state/store";

export function AppHeader({
  onOpenProfile,
  showAvatar = true,
}: {
  onOpenProfile: () => void;
  showAvatar?: boolean;
}) {
  const { balance, openWallet, identity } = useGameStore();

  return (
    <header className="app-header">
      <div className="app-header-right">
        <BalanceBadge balance={balance} onTopUp={() => openWallet("topup")} compact />
        {showAvatar ? (
          <button
            type="button"
            className="app-header-avatar"
            onClick={onOpenProfile}
            aria-label="Профиль"
          >
            <Avatar
              name={identity.displayName}
              username={identity.username}
              url={identity.avatarUrl}
              size={32}
            />
          </button>
        ) : null}
      </div>
    </header>
  );
}
