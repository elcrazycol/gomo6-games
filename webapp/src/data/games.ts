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
    kicker: "Ракета",
    description: "Множитель растёт, пока летит ракета. Забери до взрыва.",
    category: "live",
    accent: "#ff5c35",
  },
  {
    id: "plinko",
    title: "Плинко",
    kicker: "13 корзин",
    description: "Шарик скачет по колышкам и падает в корзину с множителем.",
    category: "multipliers",
    accent: "#d9f26b",
  },
  {
    id: "mines",
    title: "Mines",
    kicker: "5 × 5",
    description: "Открывай клетки, обходи мины и забирай растущий множитель.",
    category: "grid",
    accent: "#7cd7ff",
  },
  {
    id: "tower",
    title: "Башня",
    kicker: "Этажи",
    description: "Выбирай дверь на этаже и поднимайся всё выше.",
    category: "grid",
    accent: "#f7b267",
  },
  {
    id: "limbo",
    title: "Лимбо",
    kicker: "Цель",
    description: "Назначь цель и проверь, пробьёт ли её случайный множитель.",
    category: "multipliers",
    accent: "#f28db2",
  },
  {
    id: "dice",
    title: "Кубик",
    kicker: "2d6",
    description: "Меньше, ровно или больше семи — ставка на сумму двух кубиков.",
    category: "multipliers",
    accent: "#f4a261",
  },
  {
    id: "hilo",
    title: "Hilo",
    kicker: "Выше / ниже",
    description: "Угадывай следующую карту и множь ставку шаг за шагом.",
    category: "cards",
    accent: "#90d7b5",
  },
  {
    id: "blackjack",
    title: "Блэкджек",
    kicker: "21",
    description: "Набери 21 и обыграй дилера, который добирает до 17.",
    category: "cards",
    accent: "#f2c14e",
  },
  {
    id: "poker",
    title: "Видеопокер",
    kicker: "5 карт",
    description: "Оставь нужные карты, замени остальные и побей дилера.",
    category: "cards",
    accent: "#b8a7ff",
  },
  {
    id: "baccarat",
    title: "Бакара",
    kicker: "Punto Banco",
    description: "Ставь на Игрока, Банкира или Ничью — карты раздадутся сами.",
    category: "cards",
    accent: "#a8d5ba",
  },
];

export const GAME_BY_ID: Record<GameId, GameMeta> = Object.fromEntries(
  GAMES.map((game) => [game.id, game]),
) as Record<GameId, GameMeta>;

export const RTP = 0.98;
export const STAKE_PRESETS = [5, 10, 25, 50] as const;
