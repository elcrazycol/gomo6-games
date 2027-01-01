import type { Card } from "@engine/deck";

const SUIT_CHARS = ["♠", "♥", "♦", "♣"] as const;
const RANK_LABELS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

export function cardLabel(card: Card): string {
  return `${RANK_LABELS[card.rank] ?? "?"}${SUIT_CHARS[card.suit] ?? ""}`;
}

interface CardFaceProps {
  card?: Card;
  faceDown?: boolean;
  small?: boolean;
  dim?: boolean;
  selected?: boolean;
  badge?: string;
  onClick?: () => void;
}

export function CardFace({
  card,
  faceDown = false,
  small = false,
  dim = false,
  selected = false,
  badge,
  onClick,
}: CardFaceProps) {
  const red = card?.suit === 1 || card?.suit === 2;
  const classes = [
    "playing-card",
    small ? "is-small" : "",
    faceDown || !card ? "is-back" : "",
    red ? "is-red" : "",
    dim ? "is-dim" : "",
    selected ? "is-selected" : "",
    onClick ? "is-clickable" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const content = faceDown || !card ? (
    <span className="card-back-mark">G6</span>
  ) : (
    <>
      <span className="card-corner card-corner-top">
        <b>{RANK_LABELS[card.rank]}</b>
        <i>{SUIT_CHARS[card.suit]}</i>
      </span>
      <span className="card-center">{SUIT_CHARS[card.suit]}</span>
      <span className="card-corner card-corner-bottom">
        <b>{RANK_LABELS[card.rank]}</b>
        <i>{SUIT_CHARS[card.suit]}</i>
      </span>
    </>
  );
  return (
    <button
      type="button"
      className={classes}
      onClick={onClick}
      disabled={!onClick}
      aria-label={card ? cardLabel(card) : "Закрытая карта"}
    >
      {content}
      {badge ? <span className="card-badge">{badge}</span> : null}
    </button>
  );
}

export function EmptyCardSlot({ label = "" }: { label?: string }) {
  return <div className="playing-card is-empty">{label ? <span>{label}</span> : null}</div>;
}
