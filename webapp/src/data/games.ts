export type GameId =
  | "crash"
  | "plinko"
  | "mines"
  | "tower"
  | "limbo"
  | "dice"
  | "hilo"
  | "blackjack"
  | "poker"
  | "baccarat";

export type GameCategory = "live" | "grid" | "cards" | "multipliers";

export interface GameMeta {
  id: GameId;
  title: string;
  kicker: string;
  description: string;
  category: GameCategory;
  accent: string;
}

export const CATEGORY_LABELS: Record<GameCategory, string> = {
  live: "в эфире",
  grid: "поле",
  cards: "карты",
  multipliers: "множители",
};

export const GAMES: GameMeta[] = [
  {
    id: "crash",
    title: "Краш",
    kicker: "Множитель",
    description: "Множитель растёт, пока летит ракета. Забери до взрыва.",
    category: "live",
    accent: "#FFE8E1",
  },
  {
    id: "plinko",
    title: "Плинко",
    kicker: "13 корзин",
    description: "Шарик по колышкам падает в корзину с множителем.",
    category: "multipliers",
    accent: "#E3F2FF",
  },
  {
    id: "mines",
    title: "Mines",
    kicker: "5 × 5",
    description: "Открывай клетки, обходи мины и забирай множитель.",
    category: "grid",
    accent: "#E8ECFF",
  },
  {
    id: "tower",
    title: "Башня",
    kicker: "Этажи",
    description: "Выбирай дверь на этаже и поднимайся выше.",
    category: "grid",
    accent: "#FFF0DF",
  },
  {
    id: "limbo",
    title: "Лимбо",
    kicker: "Цель",
    description: "Проверь, пробьёт ли случайный множитель твою цель.",
    category: "multipliers",
    accent: "#FFE7F3",
  },
  {
    id: "dice",
    title: "Кубик",
    kicker: "2d6",
    description: "Меньше, ровно или больше семи — на сумму кубиков.",
    category: "multipliers",
    accent: "#FFF6D8",
  },
  {
    id: "hilo",
    title: "Hilo",
    kicker: "Выше / ниже",
    description: "Угадывай следующую карту и множь ставку.",
    category: "cards",
    accent: "#E4FAF0",
  },
  {
    id: "blackjack",
    title: "Блэкджек",
    kicker: "21",
    description: "Набери 21 и обыграй дилера до 17.",
    category: "cards",
    accent: "#FFF2D8",
  },
  {
    id: "poker",
    title: "Видеопокер",
    kicker: "5 карт",
    description: "Оставь нужные карты и побей дилера.",
    category: "cards",
    accent: "#ECEEFF",
  },
  {
    id: "baccarat",
    title: "Бакара",
    kicker: "Punto Banco",
    description: "Ставь на Игрока, Банкира или Ничью.",
    category: "cards",
    accent: "#E7F7EB",
  },
];

export const GAME_BY_ID: Record<GameId, GameMeta> = Object.fromEntries(
  GAMES.map((game) => [game.id, game]),
) as Record<GameId, GameMeta>;

export const RTP = 0.98;
export const STAKE_PRESETS = [5, 10, 25, 50] as const;
