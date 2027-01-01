import type { GameId } from "@/data/games";
import {
  ICON_BOMB,
  ICON_BUBBLES,
  ICON_CASTLE,
  ICON_COLLISION,
  ICON_CRYSTAL_BALL,
  ICON_CROWN,
  ICON_FLOWER_PLAYING_CARDS,
  ICON_GAME_DIE,
  ICON_JOKER,
  ICON_ROCKET,
  ICON_SPADE_SUIT,
} from "./EmojiArt";

export const GAME_EMOJI: Record<GameId, string> = {
  crash: ICON_ROCKET,
  plinko: ICON_BUBBLES,
  mines: ICON_BOMB,
  tower: ICON_CASTLE,
  limbo: ICON_CRYSTAL_BALL,
  dice: ICON_GAME_DIE,
  hilo: ICON_JOKER,
  blackjack: ICON_SPADE_SUIT,
  poker: ICON_FLOWER_PLAYING_CARDS,
  baccarat: ICON_CROWN,
};

export { ICON_COLLISION };

/** 3D Fluent Emoji artwork for game cards. */
export function GameArt({ game }: { game: GameId }) {
  return (
    <span
      className="game-art emoji-art"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: GAME_EMOJI[game] }}
    />
  );
}
