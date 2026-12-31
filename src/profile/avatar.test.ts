import { describe, expect, it } from "vitest";
import { Canvas } from "../render/canvas";
import { decodeImage, resolveAvatarUrl } from "./avatar";

describe("avatar helpers", () => {
  it("resolves absolute, API-relative and storage-key avatar URLs", () => {
    expect(resolveAvatarUrl("https://gomo6.wtf", "https://cdn.example/a.png")).toBe(
      "https://cdn.example/a.png",
    );
    expect(resolveAvatarUrl("https://gomo6.wtf/", "/storage/v1/object/post-images/u/a.png")).toBe(
      "https://gomo6.wtf/storage/v1/object/post-images/u/a.png",
    );
    expect(resolveAvatarUrl("https://gomo6.wtf", "user-1/avatar.png")).toBe(
      "https://gomo6.wtf/storage/v1/object/post-images/user-1/avatar.png",
    );
    expect(resolveAvatarUrl("https://gomo6.wtf", "user-1/avatar.mp4")).toBe(
      "https://gomo6.wtf/storage/v1/object/post-images/user-1/avatar.mp4.poster.jpg",
    );
    expect(resolveAvatarUrl("https://gomo6.wtf", "user-1/my avatar.png")).toBe(
      "https://gomo6.wtf/storage/v1/object/post-images/user-1/my%20avatar.png",
    );
    expect(resolveAvatarUrl("https://gomo6.wtf", null)).toBeNull();
    expect(resolveAvatarUrl("https://gomo6.wtf", "  ")).toBeNull();
  });

  it("decodes our PNG output into RGBA pixels", () => {
    const canvas = new Canvas(4, 3, [10, 20, 30]);
    canvas.set(1, 1, [200, 100, 50]);
    const image = decodeImage(canvas.toPng());
    expect(image).not.toBeNull();
    expect(image!.width).toBe(4);
    expect(image!.height).toBe(3);
    expect(Array.from(image!.data.slice(0, 4))).toEqual([10, 20, 30, 255]);
    const idx = (1 * 4 + 1) * 4;
    expect(Array.from(image!.data.slice(idx, idx + 4))).toEqual([200, 100, 50, 255]);
  });

  it("returns null for unknown or broken image data", () => {
    expect(decodeImage(new Uint8Array(0))).toBeNull();
    expect(decodeImage(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toBeNull();
    expect(
      decodeImage(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0]),
      ),
    ).toBeNull();
  });
});
