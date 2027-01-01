import { Bot, type CallbackContext, type InlineKeyboardMarkup, type MessageContext, type Update } from "@gomo6/bot";
import { loadConfig, loadEnvFile, type GamesConfig } from "./config";
import { JsonPnlStore, PnlLedger, formatPnlReport } from "./core/ledger";
import { PaymentRegistry } from "./core/payments";
import { renderMenuBanner } from "./render/menu";
import { DonateController } from "./donate/controller";
import { JsonDonateStore } from "./donate/store";
import { BaccaratController } from "./games/baccarat/controller";
import { BlackjackController } from "./games/blackjack/controller";
import { CrashController } from "./games/crash/controller";
import { DiceController } from "./games/dice/controller";
import { HiLoController } from "./games/hilo/controller";
import { LimboController } from "./games/limbo/controller";
import { MinesController } from "./games/mines/controller";
import { PlinkoController } from "./games/plinko/controller";
import { PokerController } from "./games/poker/controller";
import { TowerController } from "./games/tower/controller";
import { ProfileController } from "./profile/controller";
import { createWebAppServer, listenWebAppServer } from "./webapp/http";
import { resolveWebAppConfig, WebAppService } from "./webapp/service";

loadEnvFile();

function readConfig(): GamesConfig {
  try {
    return loadConfig();
  } catch (err) {
    console.error(`[games] ${(err as Error).message}`);
    process.exit(1);
  }
}

const config = readConfig();
const webappConfig = resolveWebAppConfig(config);

const bot = new Bot({
  token: config.token,
  baseUrl: config.baseUrl,
});

const payments = new PaymentRegistry(bot, config.paymentsStorePath);
const ledger = new PnlLedger(new JsonPnlStore(config.ledger.storePath));
const blackjack = new BlackjackController(bot, config, payments, ledger);
const hilo = new HiLoController(bot, config, payments, ledger);
const dice = new DiceController(bot, config, payments, ledger);
const poker = new PokerController(bot, config, payments, ledger);
const mines = new MinesController(bot, config, payments, ledger);
const baccarat = new BaccaratController(bot, config, payments, ledger);
const tower = new TowerController(bot, config, payments, ledger);
const plinko = new PlinkoController(bot, config, payments, ledger);
const limbo = new LimboController(bot, config, payments, ledger);
const crash = new CrashController(bot, config, payments, ledger);
const donate = new DonateController(
  bot,
  config,
  payments,
  new JsonDonateStore(config.donate.storePath),
);
const profile = new ProfileController(bot, config, ledger);
const webapp = new WebAppService(bot, config, ledger);

bot.on("error", (err) => {
  console.error("[games] error:", (err as Error).message);
});

const KNOWN_COMMANDS = new Set([
  "start",
  "menu",
  "games",
  "help",
  "rules",
  "blackjack",
  "bj",
  "21",
  "hilo",
  "hl",
  "dice",
  "poker",
  "mines",
  "baccarat",
  "bac",
  "tower",
  "plinko",
  "limbo",
  "crash",
  "donate",
  "donat",
  "profile",
  "pnl",
  "app",
]);

// Gomo6/Telegram inline keyboards allow at most 10 rows, so the main menu
// uses two buttons per row.
const menuRows: InlineKeyboardMarkup["inline_keyboard"] = [
  [
    { text: "Блэкджек (21)", callback_data: "menu:blackjack" },
    { text: "hilo", callback_data: "menu:hilo" },
  ],
  [
    { text: "Кубик", callback_data: "menu:dice" },
    { text: "Видеопокер", callback_data: "menu:poker" },
  ],
  [
    { text: "Mines", callback_data: "menu:mines" },
    { text: "Башня", callback_data: "menu:tower" },
  ],
  [
    { text: "Плинко", callback_data: "menu:plinko" },
    { text: "Лимбо", callback_data: "menu:limbo" },
  ],
  [
    { text: "Краш", callback_data: "menu:crash" },
    { text: "Бакара", callback_data: "menu:baccarat" },
  ],
  [{ text: "Открыть приложение", web_app: { url: webappConfig.url } }],
  [{ text: "Профиль", callback_data: "menu:profile" }],
];

const menuKeyboard: InlineKeyboardMarkup = {
  inline_keyboard: menuRows,
};

type BotUserLike = {
  id: string;
  username?: string;
  first_name?: string;
  last_name?: string;
};

function magicAppUrl(chatId: string, from: BotUserLike): string {
  const token = webapp.createLoginToken({
    id: from.id,
    chatId,
    username: from.username,
    firstName: from.first_name,
    lastName: from.last_name,
  });
  const url = new URL(webappConfig.url);
  url.searchParams.set("auth", token);
  return url.toString();
}

function menuKeyboardFor(chatId?: string, from?: BotUserLike): InlineKeyboardMarkup {
  if (!chatId || !from) return menuKeyboard;
  let url: string;
  try {
    url = magicAppUrl(chatId, from);
  } catch {
    return menuKeyboard;
  }
  return {
    inline_keyboard: menuRows.map((row) =>
      row.some((button) => Boolean(button.web_app))
        ? [
            { text: "Открыть приложение", web_app: { url: webappConfig.url } },
            { text: "В новой вкладке", url },
          ]
        : row,
    ),
  };
}

let menuBanner: Buffer | null = null;

function getMenuBanner(): Buffer {
  if (!menuBanner) menuBanner = renderMenuBanner();
  return menuBanner;
}

async function sendMenu(
  chatId: string,
  replyTo?: string,
  from?: BotUserLike,
): Promise<void> {
  await bot.sendPhoto({
    chat_id: chatId,
    photo: new Blob([new Uint8Array(getMenuBanner())], { type: "image/png" }),
    reply_to_message_id: replyTo,
    reply_markup: menuKeyboardFor(chatId, from),
  });
}

async function showMenuInPlace(
  chatId: string,
  messageId?: string,
  from?: BotUserLike,
): Promise<void> {
  if (!messageId) {
    await sendMenu(chatId, undefined, from);
    return;
  }
  try {
    await bot.editMessageMedia({
      chat_id: chatId,
      message_id: messageId,
      media: {
        type: "photo",
        media: new Blob([new Uint8Array(getMenuBanner())], { type: "image/png" }),
      },
      reply_markup: menuKeyboardFor(chatId, from),
    });
  } catch (err) {
    console.warn("[games] edit menu failed, sending fresh menu:", (err as Error).message);
    await sendMenu(chatId, messageId, from);
  }
}

async function sendHelp(chatId: string, replyTo?: string, from?: BotUserLike): Promise<void> {
  await bot.sendMessage({
    chat_id: chatId,
    text: [
      "<b>Gomo6 Games — команды</b>",
      "",
      "/blackjack (или /bj, /21) — начать игру в 21",
      "/hilo (или /hl) — начать hilo",
      "/dice — начать игру в кубик",
      "/poker — начать видеопокер",
      "/mines — начать Mines (сапёр)",
      "/tower — начать игру в Башню",
      "/plinko — начать игру в Плинко",
      "/limbo — начать игру в Лимбо",
      "/crash — начать игру в Краш (ракета)",
      "/baccarat (или /bac) — начать бакару",
      "/profile — профиль и статистика по играм",
      "/donate — банк донатов: доля, проценты и вывод",
      "/donate 50 — пополнить банк на свою сумму",
      "/pnl — PnL и фактический RTP по играм",
      "/app — открыть мини-приложение G6 Games",
      "/games — меню игр",
      "/rules — правила игр",
      "/help — эта справка",
      "",
      "Оплата идёт с твоего кошелька дропсов: выбери ставку, подтверди платёж в форме — и бот раздаст карты.",
    ].join("\n"),
    parse_mode: "HTML",
    reply_to_message_id: replyTo,
    reply_markup: menuKeyboardFor(chatId, from),
  });
}

async function sendRules(chatId: string, replyTo?: string): Promise<void> {
  await bot.sendMessage({
    chat_id: chatId,
    text: [
      "<b>Правила игр</b>",
      "",
      "<b>Блэкджек (21)</b>",
      "Цель — набрать 21 или быть ближе к 21, чем дилер.",
      "Карты 2–10 по номиналу, валет/дама/король — 10, туз — 11 или 1.",
      "Дилер добирает до 17 и останавливается на 17.",
      "Победа и блэкджек платят 1:1, ничья возвращает ставку.",
      "",
      "<b>hilo</b>",
      "На столе открыта карта. Угадай, следующая будет выше или ниже (туз — младший, король — старший).",
      "Множитель на кнопках считается от реальных шансов по оставшейся колоде: чем реже угадать — тем больше выплата.",
      "Можно продолжать или забрать накопленное в любой момент. Равная карта и неверная догадка сжигают ставку.",
      "",
      "<b>Кубик</b>",
      "Бросаются два кубика, сумма от 2 до 12. Выбери: меньше 7, ровно 7 или больше 7.",
      "Множители считаются от реальных шансов: меньше/больше 7 — 15 из 36, ровно 7 — 6 из 36.",
      "",
      "<b>Видеопокер</b>",
      "Тебе и дилеру раздаётся по 5 карт (дилер закрыт).",
      "Отметь кнопками 1–5 карты, которые оставляешь (HOLD), и нажми «Заменить» — остальные заменяются, дилер тоже меняет карты.",
      "Сравниваются финальные комбинации. Ничья возвращает ставку, победа платит по таблице (множитель к ставке):",
      "старшая карта ×1.2 · пара ×1.4 · две пары ×1.8 · сет ×2.2",
      "стрит ×4 · флеш ×5 · фулл-хаус ×8 · каре ×15 · стрит-флеш ×60 · роял-флеш ×200",
      "",
      "<b>Mines</b>",
      "На поле 5×5 спрятаны мины (3, 5 или 7 — выбираешь до ставки). Открывай клетки: каждая безопасная повышает множитель.",
      "В любой момент можно нажать «Забрать» и получить ставку × текущий множитель. Мина сжигает ставку.",
      "Множитель считается от реальных шансов: RTP / вероятность открыть все клетки подряд, максимум ×250.",
      "",
      "<b>Башня (Tower)</b>",
      "На каждом этаже несколько дверей, часть из них с ловушкой. Выбери дверь: безопасная поднимает тебя выше и увеличивает множитель.",
      "В любой момент можно нажать «Забрать» и получить ставку × текущий множитель. Ловушка сжигает ставку.",
      "Сложность: Легко — 3 двери, 1 ловушка, 8 этажей; Средне — 2 двери, 1 ловушка, 7 этажей; Хард — 3 двери, 2 ловушки, 5 этажей.",
      "Множитель считается от реальных шансов: RTP / вероятность пройти этажи подряд, максимум ×250.",
      "",
      "<b>Плинко (Plinko)</b>",
      "Шарик падает сверху по сетке колышков и попадает в одну из 13 корзин с множителем.",
      "До ставки выбираешь риск: Низкий (частые мелкие множители), Средний или Высокий (редкие крупные, до ×172).",
      "Вероятности корзин — биномиальное распределение 12 шагов, таблицы множителей настроены на ~98% RTP, выплата floor(ставка × множитель).",
      "",
      "<b>Лимбо (Limbo)</b>",
      "Выбери цель (×1.5, ×2, ×3, ×5, ×10, ×25, ×50, ×100) и ставку. Бот бросает случайный множитель.",
      "Если выпавший множитель не меньше цели — выплата floor(ставка × цель), иначе ставка сгорает.",
      "Шанс победы = RTP / цель: чем выше цель, тем реже заход и больше выплата.",
      "",
      "<b>Краш (Crash)</b>",
      "После ставки ракета летит и множитель растёт в реальном времени. Успей нажать «Забрать» до взрыва.",
      "Если успел — выплата floor(ставка × текущий множитель); если ракета взорвалась раньше — ставка сгорает.",
      "Точка краша: P(краш ≥ m) = RTP / m, 2% что ракета взорвётся сразу на ×1.00; максимум ×250.",
      "",
      "<b>Бакара (Punto Banco)</b>",
      "Выбери ставку: Игрок, Банкир или Ничья, затем ставку из списка. Карты раздаются автоматически по правилам Punto Banco из 8 колод.",
      "Туз = 1, 2–9 по номиналу, 10/валет/дама/король = 0. Сумма руки — по модулю 10; 8 или 9 с двух карт — натурал.",
      "Выплаты: Игрок 1:1, Банкир 0.95:1 (комиссия 5%), Ничья 8:1. При ничьей ставки на Игрока и Банкира возвращаются.",
      "",
      "<b>Донат в банк</b>",
      "Донат покупает долю в банке. Цена доли пересчитывается каждый день в 00:00 UTC и растёт, пока банк здоров.",
      "Если покрытие банка (баланс / обязательства) падает — проценты замедляются, а при покрытии ниже ×1 часть доли сгорает.",
      "Выводить можно частями в любой момент, если после выплаты у банка останется минимум ×4 от суммы вывода.",
    ].join("\n"),
    parse_mode: "HTML",
    reply_to_message_id: replyTo,
  });
}

async function startBlackjack(
  chatId: string,
  userId: string,
  replyTo?: string,
  existingMessageId?: string,
): Promise<void> {
  try {
    await blackjack.start(chatId, userId, replyTo, existingMessageId);
  } catch (err) {
    console.error("[games] start blackjack failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: chatId,
      text: "Не удалось открыть стол — попробуй ещё раз.",
      reply_to_message_id: replyTo,
    });
  }
}

async function startHiLo(
  chatId: string,
  userId: string,
  replyTo?: string,
  existingMessageId?: string,
): Promise<void> {
  try {
    await hilo.start(chatId, userId, replyTo, existingMessageId);
  } catch (err) {
    console.error("[games] start hilo failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: chatId,
      text: "Не удалось открыть стол — попробуй ещё раз.",
      reply_to_message_id: replyTo,
    });
  }
}

async function startDice(
  chatId: string,
  userId: string,
  replyTo?: string,
  existingMessageId?: string,
): Promise<void> {
  try {
    await dice.start(chatId, userId, replyTo, existingMessageId);
  } catch (err) {
    console.error("[games] start dice failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: chatId,
      text: "Не удалось открыть стол — попробуй ещё раз.",
      reply_to_message_id: replyTo,
    });
  }
}

async function startPoker(
  chatId: string,
  userId: string,
  replyTo?: string,
  existingMessageId?: string,
): Promise<void> {
  try {
    await poker.start(chatId, userId, replyTo, existingMessageId);
  } catch (err) {
    console.error("[games] start poker failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: chatId,
      text: "Не удалось открыть стол — попробуй ещё раз.",
      reply_to_message_id: replyTo,
    });
  }
}

async function startMines(
  chatId: string,
  userId: string,
  replyTo?: string,
  existingMessageId?: string,
): Promise<void> {
  try {
    await mines.start(chatId, userId, replyTo, existingMessageId);
  } catch (err) {
    console.error("[games] start mines failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: chatId,
      text: "Не удалось открыть поле Mines — попробуй ещё раз.",
      reply_to_message_id: replyTo,
    });
  }
}

async function startTower(
  chatId: string,
  userId: string,
  replyTo?: string,
  existingMessageId?: string,
): Promise<void> {
  try {
    await tower.start(chatId, userId, replyTo, existingMessageId);
  } catch (err) {
    console.error("[games] start tower failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: chatId,
      text: "Не удалось открыть башню — попробуй ещё раз.",
      reply_to_message_id: replyTo,
    });
  }
}

async function startPlinko(
  chatId: string,
  userId: string,
  replyTo?: string,
  existingMessageId?: string,
): Promise<void> {
  try {
    await plinko.start(chatId, userId, replyTo, existingMessageId);
  } catch (err) {
    console.error("[games] start plinko failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: chatId,
      text: "Не удалось открыть Плинко — попробуй ещё раз.",
      reply_to_message_id: replyTo,
    });
  }
}

async function startLimbo(
  chatId: string,
  userId: string,
  replyTo?: string,
  existingMessageId?: string,
): Promise<void> {
  try {
    await limbo.start(chatId, userId, replyTo, existingMessageId);
  } catch (err) {
    console.error("[games] start limbo failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: chatId,
      text: "Не удалось открыть Лимбо — попробуй ещё раз.",
      reply_to_message_id: replyTo,
    });
  }
}

async function startCrash(
  chatId: string,
  userId: string,
  replyTo?: string,
  existingMessageId?: string,
): Promise<void> {
  try {
    await crash.start(chatId, userId, replyTo, existingMessageId);
  } catch (err) {
    console.error("[games] start crash failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: chatId,
      text: "Не удалось открыть Краш — попробуй ещё раз.",
      reply_to_message_id: replyTo,
    });
  }
}

async function startBaccarat(
  chatId: string,
  userId: string,
  replyTo?: string,
  existingMessageId?: string,
): Promise<void> {
  try {
    await baccarat.start(chatId, userId, replyTo, existingMessageId);
  } catch (err) {
    console.error("[games] start baccarat failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: chatId,
      text: "Не удалось открыть стол бакары — попробуй ещё раз.",
      reply_to_message_id: replyTo,
    });
  }
}

bot.command("start", async (ctx: MessageContext) => {
  await sendMenu(ctx.chatId, ctx.messageId, ctx.from);
});

bot.command("menu", async (ctx: MessageContext) => {
  await sendMenu(ctx.chatId, ctx.messageId, ctx.from);
});

bot.command("games", async (ctx: MessageContext) => {
  await sendMenu(ctx.chatId, ctx.messageId, ctx.from);
});

bot.command("app", async (ctx: MessageContext) => {
  let url = webappConfig.url;
  try {
    url = magicAppUrl(ctx.chatId, ctx.from);
  } catch {
    /* fallback to plain web app URL */
  }
  await bot.sendMessage({
    chat_id: ctx.chatId,
    text: "<b>G6 Games</b>\nИгры на дропсы в мини-приложении.",
    parse_mode: "HTML",
    reply_to_message_id: ctx.messageId,
    reply_markup: {
      inline_keyboard: [
        [
          { text: "Открыть приложение", web_app: { url: webappConfig.url } },
          { text: "В новой вкладке", url },
        ],
      ],
    },
  });
});

bot.command("help", async (ctx: MessageContext) => {
  await sendHelp(ctx.chatId, ctx.messageId, ctx.from);
});

bot.command("rules", async (ctx: MessageContext) => {
  await sendRules(ctx.chatId, ctx.messageId);
});

for (const command of ["blackjack", "bj", "21"]) {
  bot.command(command, async (ctx: MessageContext) => {
    await startBlackjack(ctx.chatId, ctx.from.id, ctx.messageId);
  });
}

for (const command of ["hilo", "hl"]) {
  bot.command(command, async (ctx: MessageContext) => {
    await startHiLo(ctx.chatId, ctx.from.id, ctx.messageId);
  });
}

bot.command("dice", async (ctx: MessageContext) => {
  await startDice(ctx.chatId, ctx.from.id, ctx.messageId);
});

bot.command("poker", async (ctx: MessageContext) => {
  await startPoker(ctx.chatId, ctx.from.id, ctx.messageId);
});

bot.command("mines", async (ctx: MessageContext) => {
  await startMines(ctx.chatId, ctx.from.id, ctx.messageId);
});

bot.command("tower", async (ctx: MessageContext) => {
  await startTower(ctx.chatId, ctx.from.id, ctx.messageId);
});

bot.command("plinko", async (ctx: MessageContext) => {
  await startPlinko(ctx.chatId, ctx.from.id, ctx.messageId);
});

bot.command("limbo", async (ctx: MessageContext) => {
  await startLimbo(ctx.chatId, ctx.from.id, ctx.messageId);
});

bot.command("crash", async (ctx: MessageContext) => {
  await startCrash(ctx.chatId, ctx.from.id, ctx.messageId);
});

for (const command of ["baccarat", "bac"]) {
  bot.command(command, async (ctx: MessageContext) => {
    await startBaccarat(ctx.chatId, ctx.from.id, ctx.messageId);
  });
}

bot.command("profile", async (ctx: MessageContext) => {
  try {
    await profile.handleCommand(ctx);
  } catch (err) {
    console.error("[games] profile failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: ctx.chatId,
      text: "Не удалось открыть профиль — попробуй ещё раз.",
      reply_to_message_id: ctx.messageId,
    });
  }
});

bot.command("pnl", async (ctx: MessageContext) => {
  const admins = config.ledger.adminIds;
  if (admins.length > 0 && !admins.includes(ctx.from.id)) {
    await ctx.reply("Команда доступна только администраторам.");
    return;
  }
  await bot.sendMessage({
    chat_id: ctx.chatId,
    text: formatPnlReport(ledger.snapshot()),
    parse_mode: "HTML",
    reply_to_message_id: ctx.messageId,
  });
});

for (const command of ["donate", "donat"]) {
  bot.command(command, async (ctx: MessageContext) => {
    try {
      await donate.handleCommand(ctx, ctx.args);
    } catch (err) {
      console.error("[games] donate command failed:", (err as Error).message);
      await bot.sendMessage({
        chat_id: ctx.chatId,
        text: "Не удалось открыть банк донатов — попробуй ещё раз.",
        reply_to_message_id: ctx.messageId,
      });
    }
  });
}

bot.on("callback_query", async (ctx: CallbackContext) => {
  const data = ctx.data || "";
  if (data === "menu:back") {
    try {
      await ctx.answer();
    } catch {
      /* callback query may have expired */
    }
    await payments.cancelAll(ctx.from.id);
    await showMenuInPlace(ctx.chatId, ctx.callbackQuery.message?.message_id, ctx.from);
    return;
  }
  if (
    data === "menu:blackjack" ||
    data === "menu:hilo" ||
    data === "menu:dice" ||
    data === "menu:poker" ||
    data === "menu:mines" ||
    data === "menu:tower" ||
    data === "menu:plinko" ||
    data === "menu:limbo" ||
    data === "menu:crash" ||
    data === "menu:baccarat" ||
    data === "menu:profile"
  ) {
    try {
      await ctx.answer();
    } catch {
      /* callback query may have expired */
    }
    const messageId = ctx.callbackQuery.message?.message_id;
    if (data === "menu:blackjack") {
      await startBlackjack(ctx.chatId, ctx.from.id, undefined, messageId);
    } else if (data === "menu:hilo") {
      await startHiLo(ctx.chatId, ctx.from.id, undefined, messageId);
    } else if (data === "menu:dice") {
      await startDice(ctx.chatId, ctx.from.id, undefined, messageId);
    } else if (data === "menu:poker") {
      await startPoker(ctx.chatId, ctx.from.id, undefined, messageId);
    } else if (data === "menu:mines") {
      await startMines(ctx.chatId, ctx.from.id, undefined, messageId);
    } else if (data === "menu:tower") {
      await startTower(ctx.chatId, ctx.from.id, undefined, messageId);
    } else if (data === "menu:plinko") {
      await startPlinko(ctx.chatId, ctx.from.id, undefined, messageId);
    } else if (data === "menu:limbo") {
      await startLimbo(ctx.chatId, ctx.from.id, undefined, messageId);
    } else if (data === "menu:crash") {
      await startCrash(ctx.chatId, ctx.from.id, undefined, messageId);
    } else if (data === "menu:baccarat") {
      await startBaccarat(ctx.chatId, ctx.from.id, undefined, messageId);
    } else {
      try {
        await profile.open(
          ctx.chatId,
          ctx.from.id,
          undefined,
          messageId,
          { username: ctx.from.username, firstName: ctx.from.first_name },
        );
      } catch (err) {
        console.error("[games] open profile failed:", (err as Error).message);
      }
    }
    return;
  }
  try {
    if (await blackjack.handleCallback(ctx)) return;
    if (await hilo.handleCallback(ctx)) return;
    if (await dice.handleCallback(ctx)) return;
    if (await poker.handleCallback(ctx)) return;
    if (await mines.handleCallback(ctx)) return;
    if (await tower.handleCallback(ctx)) return;
    if (await plinko.handleCallback(ctx)) return;
    if (await limbo.handleCallback(ctx)) return;
    if (await crash.handleCallback(ctx)) return;
    if (await baccarat.handleCallback(ctx)) return;
    if (await donate.handleCallback(ctx)) return;
  } catch (err) {
    console.error("[games] callback error:", (err as Error).message);
    try {
      await ctx.answer("Ошибка игры — попробуй ещё раз", { show_alert: true });
    } catch {
      /* already answered */
    }
  }
});

bot.on("drops_payment", async (ctx) => {
  try {
    await webapp.handleDropsPayment(ctx.payment);
  } catch (err) {
    console.error("[webapp] drops_payment failed:", (err as Error).message);
  }
});

bot.on("update", async (update: Update) => {
  for (const controller of [blackjack, hilo, dice, poker, mines, tower, plinko, limbo, crash, baccarat, donate]) {
    try {
      await controller.handleUpdate(update);
    } catch (err) {
      console.error("[games] update error:", (err as Error).message);
    }
  }
});

bot.on("message", async (ctx: MessageContext) => {
  if (ctx.command && KNOWN_COMMANDS.has(ctx.command)) return;
  if (ctx.command) {
    await ctx.reply("Неизвестная команда. Список команд — /help");
    return;
  }
  await sendMenu(ctx.chatId, ctx.messageId);
});

async function bootstrap(): Promise<void> {
  try {
    const apiServer = createWebAppServer(webapp);
    const apiPort = await listenWebAppServer(apiServer, webappConfig.port);
    console.log(`[webapp] API listening on 127.0.0.1:${apiPort}`);
  } catch (err) {
    console.error("[webapp] failed to start API server:", (err as Error).message);
  }

  try {
    await bot.setChatMenuButton({
      menu_button: {
        type: "web_app",
        text: "Игры",
        web_app: { url: webappConfig.url },
      },
    });
  } catch (err) {
    console.warn("[games] setChatMenuButton failed:", (err as Error).message);
  }

  try {
    await bot.setMyName({ name: "Gomo6 Games" });
    await bot.setMyShortDescription({
      short_description: "Игры на дропсы: Блэкджек 21 и будущие игры",
    });
    await bot.setMyDescription({
      description:
        "Gomo6 Games — бот с играми на дропсы: Блэкджек (21), hilo, Кубик, Видеопокер 1:1 с дилером, Mines, Башня, Плинко, Лимбо, Краш и Бакара. Есть профиль со статистикой (/profile) и банк донатов с ежедневными процентами (/donate). Ставки, оплата через подтверждение и живые столы прямо в сообщении.",
    });
    await bot.setMyCommands({
      commands: [
        { command: "start", description: "Открыть меню игр" },
        { command: "blackjack", description: "Играть в блэкджек (21)" },
        { command: "hilo", description: "Играть в hilo" },
        { command: "dice", description: "Играть в кубик" },
        { command: "poker", description: "Играть в видеопокер" },
        { command: "mines", description: "Играть в Mines (сапёр)" },
        { command: "tower", description: "Играть в Башню (Tower)" },
        { command: "plinko", description: "Играть в Плинко (Plinko)" },
        { command: "limbo", description: "Играть в Лимбо (Limbo)" },
        { command: "crash", description: "Играть в Краш (Crash)" },
        { command: "baccarat", description: "Играть в бакару (Punto Banco)" },
        { command: "app", description: "Открыть мини-приложение G6 Games" },
        { command: "profile", description: "Профиль и статистика по играм" },
        { command: "donate", description: "Банк донатов: доля, проценты, вывод" },
        { command: "pnl", description: "PnL и фактический RTP по играм" },
        { command: "rules", description: "Правила игр" },
        { command: "help", description: "Справка по командам" },
      ],
    });
  } catch (err) {
    console.warn("[games] bootstrap settings failed:", (err as Error).message);
  }

  try {
    const me = await bot.getMe();
    console.log(`[games] started as @${me.username}`);
  } catch {
    /* getMe is only informational */
  }
  console.log(
    `[games] baseUrl=${config.baseUrl} stakes=${config.stakes.join(",")} rtp=${config.rtp} paymentTtl=${config.paymentTtlSeconds}s donateRate=${config.donate.dailyRate} reserveMult=${config.donate.reserveMult}`,
  );
  await bot.startPolling({ timeout: 25 });
}

void bootstrap().catch((err) => {
  console.error("[games] fatal:", (err as Error).message);
  process.exit(1);
});
