import type { CSSProperties } from "react";
import { ICON_COLLISION, ICON_ROCKET } from "./EmojiArt";

/** Fluent Emoji 3D rocket (Microsoft, MIT) rendered inline. */
export function RocketIcon({
  className = "",
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={`emoji-art ${className}`}
      style={style}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICON_ROCKET }}
    />
  );
}

/** Fluent Emoji 3D collision burst for the crash moment. */
export function RocketBurst({
  className = "",
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={`emoji-art ${className}`}
      style={style}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICON_COLLISION }}
    />
  );
}
