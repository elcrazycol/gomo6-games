import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@gomo6/bot";
import type { UserProfileSnapshot } from "../core/ledger";
import { ProfileController } from "./controller";

function statsFixture(): UserProfileSnapshot {
  return {
    userId: "user-1",
    totalGames: 17,
    totalStakeVolume: 425,
    totalPayoutVolume: 510,
    net: -85,
    rtp: 510 / 425,
    avgStake: 25,
    games: [
      {
        game: "mines",
        label: "Mines",
        bucket: { stakeCount: 10, stakeVolume: 250, payoutCount: 6, payoutVolume: 300 },
        games: 10,
        stakeVolume: 250,
        payoutVolume: 300,
        net: -50,
        rtp: 1.2,
        share: 10 / 17,
      },
      {
        game: "blackjack",
        label: "Блэкджек",
        bucket: { stakeCount: 7, stakeVolume: 175, payoutCount: 4, payoutVolume: 210 },
        games: 7,
        stakeVolume: 175,
        payoutVolume: 210,
        net: -35,
        rtp: 1.2,
        share: 7 / 17,
      },
    ],
  };
}

describe("profile controller", () => {
  it("finds the public identity, loads the avatar and sends a profile card", async () => {
    const sendPhoto = vi.fn(async (params: Record<string, any>) => {
      return { message_id: "msg-1", ...params };
    });
    const editMessageMedia = vi.fn(async (params: Record<string, any>) => ({
      message_id: params.message_id,
    }));
    const bot = { sendPhoto, editMessageMedia } as unknown as Bot;
    const fetchIdentity = vi.fn(async () => ({
      username: "lesha",
      displayName: "Лёша",
      avatarUrl: "user-1/avatar.png",
    }));
    const loadAvatar = vi.fn(async () => null);
    const controller = new ProfileController(
      bot,
      { baseUrl: "https://gomo6.wtf" },
      { userProfile: () => statsFixture() },
      { fetchIdentity, loadAvatar },
    );

    await controller.open("chat", "user-1", "reply-1", undefined, {
      username: "fallback",
      firstName: "Fallback",
    });

    expect(fetchIdentity).toHaveBeenCalledWith("user-1", "https://gomo6.wtf");
    expect(loadAvatar).toHaveBeenCalledWith("https://gomo6.wtf", "user-1/avatar.png");
    expect(sendPhoto).toHaveBeenCalledTimes(1);
    const params = sendPhoto.mock.calls[0][0];
    expect(params.chat_id).toBe("chat");
    expect(params.reply_to_message_id).toBe("reply-1");
    expect(params.photo).toBeInstanceOf(Blob);
    expect(params.parse_mode).toBe("HTML");
    expect(params.caption).toContain("Профиль @lesha");
    expect(params.caption).toContain("Игр сыграно: <b>17</b>");
    expect(params.caption).toContain("Профит: <b>-85 дропсов</b>");
    expect(params.caption).toContain("Любимые игры: Mines — 10 игр, Блэкджек — 7 игр");
    expect(params.reply_markup).toEqual({
      inline_keyboard: [[{ text: "К играм", callback_data: "menu:back" }]],
    });
    expect(editMessageMedia).not.toHaveBeenCalled();
  });

  it("edits the menu message in place and falls back to message context identity", async () => {
    const sendPhoto = vi.fn();
    const editMessageMedia = vi.fn(async (params: Record<string, any>) => ({
      message_id: params.message_id,
    }));
    const bot = { sendPhoto, editMessageMedia } as unknown as Bot;
    const controller = new ProfileController(
      bot,
      { baseUrl: "http://localhost:8080" },
      { userProfile: () => statsFixture() },
      {
        fetchIdentity: async () => null,
        loadAvatar: async () => null,
      },
    );

    await controller.open("chat", "user-1", undefined, "menu-msg", {
      username: "fallback_user",
      firstName: "Вася",
    });

    expect(sendPhoto).not.toHaveBeenCalled();
    expect(editMessageMedia).toHaveBeenCalledTimes(1);
    const params = editMessageMedia.mock.calls[0][0];
    expect(params.message_id).toBe("menu-msg");
    expect(params.media.type).toBe("photo");
    expect(params.media.caption).toContain("Профиль @fallback_user");
    expect(params.media.parse_mode).toBe("HTML");
  });

  it("sends an empty-state profile for a player without games", async () => {
    const sendPhoto = vi.fn(async (params: Record<string, any>) => ({
      message_id: "msg-1",
      ...params,
    }));
    const bot = { sendPhoto, editMessageMedia: vi.fn() } as unknown as Bot;
    const controller = new ProfileController(
      bot,
      { baseUrl: "https://gomo6.wtf" },
      {
        userProfile: () => ({
          userId: "user-2",
          totalGames: 0,
          totalStakeVolume: 0,
          totalPayoutVolume: 0,
          net: 0,
          rtp: null,
          avgStake: 0,
          games: [],
        }),
      },
      {
        fetchIdentity: async () => null,
        loadAvatar: async () => null,
      },
    );

    await controller.open("chat", "user-2", "reply-2", undefined, {
      username: "newbie",
      firstName: "Newbie",
    });
    const caption = sendPhoto.mock.calls[0][0].caption;
    expect(caption).toContain("Игр пока нет");
    expect(caption).not.toContain("Любимые игры");
  });
});
