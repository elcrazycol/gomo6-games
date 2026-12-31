import jpeg from "jpeg-js";
import { PNG } from "pngjs";

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

const MAX_AVATAR_BYTES = 6 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 3500;

/** Resolves an avatar value from Gomo6 into a fetchable URL. */
export function resolveAvatarUrl(baseUrl: string, avatarUrl: string | null | undefined): string | null {
  if (!avatarUrl) return null;
  const value = avatarUrl.trim();
  if (!value) return null;
  const base = baseUrl.replace(/\/+$/, "");
  if (/^https?:\/\//i.test(value)) return value;
  // Animated avatars store a video key; their poster frame is a JPEG.
  const key = /\.(mp4|webm)$/i.test(value) ? `${value}.poster.jpg` : value;
  if (key.startsWith("/")) return `${base}${key}`;
  const encoded = key
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${base}/storage/v1/object/post-images/${encoded}`;
}

/** Decodes PNG or JPEG bytes into RGBA pixels. Returns null for anything else. */
export function decodeImage(bytes: Uint8Array): RgbaImage | null {
  if (bytes.length < 8) return null;
  try {
    // PNG signature.
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      const png = PNG.sync.read(Buffer.from(bytes));
      return {
        width: png.width,
        height: png.height,
        data: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.byteLength),
      };
    }
    // JPEG starts with FF D8.
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      const decoded = jpeg.decode(Buffer.from(bytes), {
        useTArray: true,
        formatAsRGBA: true,
        maxMemoryUsageInMB: 64,
      });
      return {
        width: decoded.width,
        height: decoded.height,
        data: new Uint8Array(
          decoded.data.buffer,
          decoded.data.byteOffset,
          decoded.data.byteLength,
        ),
      };
    }
  } catch {
    return null;
  }
  return null;
}

/** Best-effort fetch + decode of a player's avatar; null falls back to initials. */
export async function fetchAvatarImage(
  baseUrl: string,
  avatarUrl: string | null | undefined,
): Promise<RgbaImage | null> {
  const url = resolveAvatarUrl(baseUrl, avatarUrl);
  if (!url) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    const length = Number(response.headers.get("content-length") ?? "0");
    if (Number.isFinite(length) && length > MAX_AVATAR_BYTES) return null;
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > MAX_AVATAR_BYTES) return null;
    return decodeImage(buffer);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
