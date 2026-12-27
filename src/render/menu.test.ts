import { describe, expect, it } from "vitest";
import {
  MENU_BANNER_HEIGHT,
  MENU_BANNER_WIDTH,
  renderMenuBanner,
} from "./menu";

describe("menu banner renderer", () => {
  it("renders a PNG with the expected signature and dimensions", () => {
    const png = renderMenuBanner();
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    expect(png.readUInt32BE(16)).toBe(MENU_BANNER_WIDTH);
    expect(png.readUInt32BE(20)).toBe(MENU_BANNER_HEIGHT);
    expect(png.length).toBeGreaterThan(1000);
  });
});
