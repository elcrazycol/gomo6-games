import { Bot, type CallbackContext, type InlineKeyboardMarkup, type MessageContext, type Update } from "@gomo6/bot";
import { loadConfig, loadEnvFile, type GamesConfig } from "./config";
import { BlackjackController } from "./games/blackjack/controller";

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

const bot = new Bot({
  token: config.token,
  baseUrl: config.baseUrl,
});

const blackjack = new BlackjackController(bot, config);

bot.on("error", (err) => {
  console.error("[games] error:", (err as Error).message);
});

const KNOWN_COMMANDS = new Set(["start", "menu", "games", "help", "rules", "blackjack", "bj", "21"]);

const menuKeyboard: InlineKeyboardMarkup = {
  inline_keyboard: [[{ text: "Блэкджек (21)", callback_data: "menu:blackjack" }]],
};

async function sendMenu(chatId: string, replyTo?: string): Promise<void> {
  await bot.sendMessage({
    chat_id: chatId,
    text: [
      "<b>Gomo6 Games</b>",
      "",
      "Игры на дропсы внутри Gomo6. Выбирай игру:",
      "",
      "<b>Блэкджек (21)</b> — набери 21 или остановись раньше дилера.",
      "",
      "Команды: /blackjack, /rules, /help",
    ].join("\n"),
    parse_mode: "HTML",
    reply_to_message_id: replyTo,
    reply_markup: menuKeyboard,
  });
}

async function sendHelp(chatId: string, replyTo?: string): Promise<void> {
  await bot.sendMessage({
    chat_id: chatId,
    text: [
      "<b>Gomo6 Games — команды</b>",
      "",
      "/blackjack (или /bj, /21) — начать игру в 21",
      "/games — меню игр",
      "/rules — правила блэкджека",
      "/help — эта справка",
      "",
      "Оплата идёт с твоего кошелька дропсов: выбери ставку, подтверди платёж в форме — и бот раздаст карты.",
    ].join("\n"),
    parse_mode: "HTML",
    reply_to_message_id: replyTo,
    reply_markup: { inline_keyboard: [[{ text: "Играть в 21", callback_data: "menu:blackjack" }]] },
  });
}

async function sendRules(chatId: string, replyTo?: string): Promise<void> {
  await bot.sendMessage({
    chat_id: chatId,
    text: [
      "<b>Блэкджек (21) — правила</b>",
      "",
      "Цель — набрать 21 или быть ближе к 21, чем дилер.",
      "Карты 2–10 считаются по номиналу, валет/дама/король — 10, туз — 11 или 1.",
      "Дилер добирает карты, пока у него меньше 17, и останавливается на 17.",
      "Победа и блэкджек платят 1:1, ничья возвращает ставку.",
      "",
      "Кнопки: <b>Ещё</b> — взять карту, <b>Хватит</b> — передать ход дилеру.",
    ].join("\n"),
    parse_mode: "HTML",
    reply_to_message_id: replyTo,
  });
}

async function startBlackjack(chatId: string, userId: string, replyTo?: string): Promise<void> {
  try {
    await blackjack.start(chatId, userId, replyTo);
  } catch (err) {
    console.error("[games] start blackjack failed:", (err as Error).message);
    await bot.sendMessage({
      chat_id: chatId,
      text: "Не удалось открыть стол — попробуй ещё раз.",
      reply_to_message_id: replyTo,
    });
  }
}

bot.command("start", async (ctx: MessageContext) => {
  await sendMenu(ctx.chatId, ctx.messageId);
});

bot.command("menu", async (ctx: MessageContext) => {
  await sendMenu(ctx.chatId, ctx.messageId);
});

bot.command("games", async (ctx: MessageContext) => {
  await sendMenu(ctx.chatId, ctx.messageId);
});

bot.command("help", async (ctx: MessageContext) => {
  await sendHelp(ctx.chatId, ctx.messageId);
});

bot.command("rules", async (ctx: MessageContext) => {
  await sendRules(ctx.chatId, ctx.messageId);
});

for (const command of ["blackjack", "bj", "21"]) {
  bot.command(command, async (ctx: MessageContext) => {
    await startBlackjack(ctx.chatId, ctx.from.id, ctx.messageId);
  });
}

bot.on("callback_query", async (ctx: CallbackContext) => {
  const data = ctx.data || "";
  if (data === "menu:blackjack") {
    try {
      await ctx.answer();
    } catch {
      /* callback query may have expired */
    }
    await startBlackjack(ctx.chatId, ctx.from.id, ctx.callbackQuery.message?.message_id);
    return;
  }
  try {
    if (await blackjack.handleCallback(ctx)) return;
  } catch (err) {
    console.error("[blackjack] callback error:", (err as Error).message);
    try {
      await ctx.answer("Ошибка игры — попробуй ещё раз", { show_alert: true });
    } catch {
      /* already answered */
    }
  }
});

bot.on("update", async (update: Update) => {
  try {
    await blackjack.handleUpdate(update);
  } catch (err) {
    console.error("[blackjack] update error:", (err as Error).message);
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
    await bot.setMyName({ name: "Gomo6 Games" });
    await bot.setMyShortDescription({
      short_description: "Игры на дропсы: Блэкджек 21 и будущие игры",
    });
    await bot.setMyDescription({
      description:
        "Gomo6 Games — бот с играми на дропсы. Сейчас доступен Блэкджек (21): ставки, оплата через подтверждение и живые карты прямо в сообщении.",
    });
    await bot.setMyCommands({
      commands: [
        { command: "start", description: "Открыть меню игр" },
        { command: "blackjack", description: "Играть в блэкджек (21)" },
        { command: "rules", description: "Правила блэкджека" },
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
    `[games] baseUrl=${config.baseUrl} stakes=${config.stakes.join(",")} paymentTtl=${config.paymentTtlSeconds}s`,
  );
  await bot.startPolling({ timeout: 25 });
}

void bootstrap().catch((err) => {
  console.error("[games] fatal:", (err as Error).message);
  process.exit(1);
});
