export type Suit = 0 | 1 | 2 | 3; // spade, heart, diamond, club

export interface Card {
  rank: number; // 1 = Ace (low in Hi-Lo), 11 = J, 12 = Q, 13 = K
  suit: Suit;
}

export const DEFAULT_DECKS = 6;

/** Builds a shuffled multi-deck shoe. */
export function createShoe(decks = DEFAULT_DECKS, rng: () => number = Math.random): Card[] {
  const cards: Card[] = [];
  for (let deck = 0; deck < decks; deck++) {
    for (let suit = 0 as Suit; suit < 4; suit++) {
      for (let rank = 1; rank <= 13; rank++) cards.push({ rank, suit });
    }
  }
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
