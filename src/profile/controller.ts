import type { Bot, MessageContext } from "@gomo6/bot";
import type { GamesConfig } from "../config";
import type { UserProfileSnapshot } from "../core/ledger";
import { formatDrops } from "../utils/drops";
import { fetchAvatarImage, type RgbaImage } from "./avatar";
import { renderProfileCard } from "./render";

const IDENTITY_TIMEOUT_MS = 3000;

export interface ProfileIdentity {
  username?: string;
  displayName?: string;
  avatarUrl?: string;
}

export interface ProfileFallback {
  username?: string;
  firstName?: string;
}

export interface ProfileStatsSource {
  userProfile(userId: string): UserProfileSnapshot;
}

export interface ProfileControllerOptions {
  fetchIdentity?: (userId: string, baseUrl: string) => Promise<ProfileIdentity | null>;
  loadAvatar?: (baseUrl: string, avatarUrl: string | null | undefined) => Promise<RgbaImage | null>;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatInt(value: number): string {
  return String(Math.round(Math.abs(value))).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function formatProfitText(net: number): string {
  const rounded = Math.round(net);
  const word = formatDrops(Math.abs(rounded)).split(" ").slice(1).join(" ");
  if (rounded === 0) return `0 ${word}`;
  return `${rounded > 0 ? "+" : "-"}${formatInt(rounded)} ${word}`;
}

function formatGamesCount(count: number): string {
  const mod10 = Math.abs(count) % 10;
  const mod100 = Math.abs(count) % 100;
  if (mod10 === 1 && mod100 !== 11) return "игра";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "игры";
  return "игр";
}

/** Public profile summary from the same Gomo6 backend the bot talks to. */
export async function fetchPublicIdentity(
  userId: string,
  baseUrl: string,
): Promise<ProfileIdentity | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), IDENTITY_TIMEOUT_MS);
  try {
    const base = baseUrl.replace(/\/+$/, "");
    const response = await fetch(
      `${base}/api/v1/profiles/summary?ids=${encodeURIComponent(userId)}`,
      { signal: controller.signal },
    );
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      data?: Array<{
        id?: string;
        username?: string;
        display_name?: string | null;
        avatar_url?: string | null;
      }>;
    };
    const row = Array.isArray(payload.data)
      ? payload.data.find((item) => item.id === userId) ?? payload.data[0]
      : undefined;
    if (!row) return null;
    return {
      username: row.username || undefined,
      displayName: row.display_name || undefined,
      avatarUrl: row.avatar_url || undefined,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function buildCaption(
  displayName: string,
  username: string,
  stats: UserProfileSnapshot,
): string {
  const header = username
    ? `@${escapeHtml(username)}`
    : escapeHtml(displayName || "Игрок");
  const lines = [`<b>Профиль ${header}</b>`];
  if (stats.totalGames <= 0) {
    lines.push("Игр пока нет — заходи в /games и выбирай игру.");
    return lines.join("\n");
  }
  lines.push(`Игр сыграно: <b>${formatInt(stats.totalGames)}</b> (${stats.totalGames} ${formatGamesCount(stats.totalGames)})`);
  lines.push(`Ставок на: <b>${formatInt(stats.totalStakeVolume)}</b> дропсов · выплачено: <b>${formatInt(stats.totalPayoutVolume)}</b>`);
  lines.push(`Профит: <b>${formatProfitText(stats.net)}</b>`);
  if (stats.rtp !== null) {
    lines.push(`Фактический RTP: <b>${(stats.rtp * 100).toFixed(1)}%</b>`);
  }
  const favorites = stats.games
    .slice(0, 3)
    .map((game) => `${escapeHtml(game.label)} — ${game.games} ${formatGamesCount(game.games)}`);
  if (favorites.length > 0) {
    lines.push(`Любимые игры: ${favorites.join(", ")}`);
  }
  return lines.join("\n");
}

export class ProfileController {
  private readonly fetchIdentity: (userId: string, baseUrl: string) => Promise<ProfileIdentity | null>;
  private readonly loadAvatar: (
    baseUrl: string,
    avatarUrl: string | null | undefined,
  ) => Promise<RgbaImage | null>;

  constructor(
    private readonly bot: Bot,
    private readonly config: Pick<GamesConfig, "baseUrl">,
    private readonly stats: ProfileStatsSource,
    options: ProfileControllerOptions = {},
  ) {
    this.fetchIdentity = options.fetchIdentity ?? fetchPublicIdentity;
    this.loadAvatar = options.loadAvatar ?? fetchAvatarImage;
  }

  async handleCommand(ctx: MessageContext): Promise<void> {
    await this.open(ctx.chatId, ctx.from.id, ctx.messageId, undefined, {
      username: ctx.from.username,
      firstName: ctx.from.first_name,
    });
  }

  async open(
    chatId: string,
    userId: string,
    replyTo?: string,
    existingMessageId?: string,
    fallback: ProfileFallback = {},
  ): Promise<void> {
    let identity: ProfileIdentity | null = null;
    try {
      identity = await this.fetchIdentity(userId, this.config.baseUrl);
    } catch {
      identity = null;
    }

    const username = (identity?.username || fallback.username || "player").replace(/^@+/, "");
    const displayName =
      identity?.displayName || fallback.firstName || (fallback.username ? `@${fallback.username}` : "") || username;
    const avatar = identity?.avatarUrl
      ? await this.loadAvatar(this.config.baseUrl, identity.avatarUrl).catch(() => null)
      : null;

    const profileStats = this.stats.userProfile(userId);
    const png = renderProfileCard({
      username,
      displayName,
      avatar,
      stats: profileStats,
    });
    const caption = buildCaption(displayName, username, profileStats);
    const keyboard = {
      inline_keyboard: [[{ text: "К играм", callback_data: "menu:back" }]],
    };
    const photo = new Blob([new Uint8Array(png)], { type: "image/png" });

    if (existingMessageId) {
      try {
        await this.bot.editMessageMedia({
          chat_id: chatId,
          message_id: existingMessageId,
          media: {
            type: "photo",
            media: photo,
            caption,
            parse_mode: "HTML",
          },
          reply_markup: keyboard,
        });
        return;
      } catch (err) {
        console.warn("[profile] edit failed, sending fresh card:", (err as Error).message);
      }
    }

    await this.bot.sendPhoto({
      chat_id: chatId,
      photo,
      caption,
      parse_mode: "HTML",
      reply_to_message_id: replyTo,
      reply_markup: keyboard,
    });
  }
}
