import type { ButtonHTMLAttributes, ReactNode } from "react";
import { STAKE_PRESETS } from "@/data/games";
import { formatDrops } from "@/lib/format";
import { haptic } from "@/lib/gomo";
import { Icon } from "./Icons";

interface StakePickerProps {
  stake: number;
  onChange: (stake: number) => void;
  disabled?: boolean;
  presets?: readonly number[];
}

export function StakePicker({
  stake,
  onChange,
  disabled = false,
  presets = STAKE_PRESETS,
}: StakePickerProps) {
  return (
    <div className="stake-picker" role="group" aria-label="Ставка">
      {presets.map((value) => (
        <button
          key={value}
          type="button"
          className={`chip ${stake === value ? "is-active" : ""}`}
          disabled={disabled}
          onClick={() => {
            haptic("select");
            onChange(value);
          }}
        >
          {value}
        </button>
      ))}
    </div>
  );
}

interface ActionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "quiet";
  hint?: string;
  icon?: ReactNode;
}

export function ActionButton({
  variant = "primary",
  hint,
  icon,
  children,
  className = "",
  onClick,
  ...rest
}: ActionButtonProps) {
  return (
    <button
      type="button"
      className={`action-button is-${variant} ${className}`}
      onClick={(event) => {
        haptic("tap");
        onClick?.(event);
      }}
      {...rest}
    >
      <span className="action-button-main">
        {icon}
        <span>{children}</span>
      </span>
      {hint ? <span className="action-button-hint">{hint}</span> : null}
    </button>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
  size = "md",
}: {
  options: Array<{ value: T; label: ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  return (
    <div className={`segmented is-${size}`} role="group">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          disabled={disabled}
          className={`segmented-item ${option.value === value ? "is-active" : ""}`}
          onClick={() => {
            haptic("select");
            onChange(option.value);
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function BalanceBadge({
  balance,
  onTopUp,
  compact = false,
}: {
  balance: number;
  onTopUp?: () => void;
  compact?: boolean;
}) {
  return (
    <div className={`balance-badge ${compact ? "is-compact" : ""}`}>
      <Icon name="drop" size={15} />
      <span className="balance-value">{formatDrops(balance)}</span>
      {onTopUp ? (
        <button
          type="button"
          className="balance-plus"
          onClick={() => {
            haptic("tap");
            onTopUp();
          }}
          aria-label="Пополнить демо-баланс"
        >
          <Icon name="plus" size={13} />
        </button>
      ) : null}
    </div>
  );
}

export function OutcomeBanner({
  tone,
  title,
  subtitle,
  compact = false,
}: {
  tone: "win" | "lose" | "neutral";
  title: string;
  subtitle?: string;
  compact?: boolean;
}) {
  return (
    <div className={`outcome-banner is-${tone} ${compact ? "is-compact" : ""}`} role="status">
      <span className="outcome-dot" />
      <div>
        <strong>{title}</strong>
        {subtitle ? <span>{subtitle}</span> : null}
      </div>
    </div>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <div className="empty-note">{children}</div>;
}
