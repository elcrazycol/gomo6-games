# Gomo6 Games

Игровой бот для Gomo6 на дропсах. Первая игра — **Блэкджек (21)**; структура проекта рассчитана на добавление новых игр.

## Что умеет

- `/start`, `/games` — меню игр
- `/blackjack` (`/bj`, `/21`) — стол блэкджека
- `/rules` — правила 21
- `/help` — список команд

В игре:

- ставки из `GAME_STAKES` (по умолчанию `5, 10, 25, 50` дропсов);
- оплата через Bot API `createDropsPayment` и подтверждение в шторке Gomo6;
- одна картинка стола 820×470, которая перерисовывается через `editMessageMedia` на каждом ходе — без текстовых подписей, только карты, очки, ставка и статус;
- `Ещё` / `Хватит`, дилер добирает до 17;
- выплата через `transferDrops` с идемпотентным ключом `blackjack:<id>:round:<n>:payout`;
- при победе/блэкджеке — 1:1, ничья возвращает ставку.

## Требования

- Node.js 20+ (локально проверено на Node 26)
- Токен бота Gomo6 (`gomo6_bot_...`) — получить через `@witchhutbot` или https://dev.gomo6.wtf/bots
- Баланс бота в дропсах: бот платит выигрыши из своего кошелька, поэтому перед игрой пополни кошелёк бота (например, переводом на `@username` бота).

## Запуск локально

```bash
cd /Users/lesha/codes/gomo6-games
cp .env.example .env
# вставь токен в GOMO6_BOT_TOKEN
npm install
npm run dev
```

По умолчанию `GOMO6_BASE_URL=http://localhost:8080` (локальный backend gomo6). Для продакшена: `https://gomo6.wtf`.

Проверки:

```bash
npm run typecheck
npm test
npm run build
npm start
```

## Переменные окружения

| Переменная | По умолчанию | Описание |
|---|---|---|
| `GOMO6_BOT_TOKEN` | — | токен бота (обязателен) |
| `GOMO6_BASE_URL` | `http://localhost:8080` | адрес Bot API |
| `GAME_STAKES` | `5,10,25,50` | доступные ставки через запятую |
| `PAYMENT_TTL_SECONDS` | `600` | срок оплаты счёта |

## Структура

```
src/
  index.ts                    точка входа, команды, меню, роутинг callback/update
  config.ts                   env + .env loader
  utils/drops.ts              склонения «дропс/дропса/дропсов»
  render/
    canvas.ts                 софтверный canvas (фигуры, текст)
    font.ts                   5×7 bitmap-шрифт
    png.ts                    PNG-энкодер на node:zlib (без нативных зависимостей)
    cards.ts                  отрисовка игральных карт
  games/blackjack/
    engine.ts                 колода, подсчёт очков, правила, расчёт выплаты
    types.ts                  состояние сессии и payload платежа
    render.ts                 отрисовка стола 820×470 в PNG
    controller.ts             состояние игр, callback'и, оплата, выплаты
    engine.test.ts            тесты правил
    render.test.ts            тесты рендера
```

## Как добавить новую игру

1. Создать `src/games/<game>/` с `engine.ts` (чистая логика + тесты), `render.ts` (если нужна картинка через `src/render/`), `controller.ts` (callback-префикс вида `<short>:` и обработка `drops_payment` по `payload.game`).
2. Добавить команду и кнопку в меню в `src/index.ts`.
3. В `handleUpdate` нового контроллера проверять свой `payload.game`; чужие payload'ы игнорировать.
4. Ставки и общий TTL брать из `GamesConfig`.

Состояние текущих партий хранится в памяти процесса (как в Demo Echo Bot); после рестарта активные столы теряются, а ожидающие оплаты истекают по TTL. Для продакшена позже можно добавить персистентное хранилище сессий.
