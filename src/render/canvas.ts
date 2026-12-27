import { FONT } from "./font";
import { encodePng } from "./png";

export type RGB = [number, number, number];
export type TextAlign = "left" | "center" | "right";

/** Tiny software canvas — zero native dependencies, enough for game tables. */
export class Canvas {
  readonly width: number;
  readonly height: number;
  readonly data: Buffer;

  constructor(width: number, height: number, background?: RGB) {
    this.width = width;
    this.height = height;
    this.data = Buffer.alloc(width * height * 4, 255);
    if (background) this.fillRect(0, 0, width, height, background);
  }

  set(x: number, y: number, color: RGB, alpha = 255): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    if (alpha >= 255) {
      this.data[i] = color[0];
      this.data[i + 1] = color[1];
      this.data[i + 2] = color[2];
      this.data[i + 3] = 255;
    } else {
      const a = alpha / 255;
      this.data[i] = Math.round(this.data[i] * (1 - a) + color[0] * a);
      this.data[i + 1] = Math.round(this.data[i + 1] * (1 - a) + color[1] * a);
      this.data[i + 2] = Math.round(this.data[i + 2] * (1 - a) + color[2] * a);
      this.data[i + 3] = 255;
    }
  }

  fillRect(x: number, y: number, w: number, h: number, color: RGB, alpha = 255): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = Math.round(x + w);
    const y1 = Math.round(y + h);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) this.set(xx, yy, color, alpha);
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, color: RGB, width = 1): void {
    this.fillRect(x, y, w, width, color);
    this.fillRect(x, y + h - width, w, width, color);
    this.fillRect(x, y, width, h, color);
    this.fillRect(x + w - width, y, width, h, color);
  }

  fillRoundedRect(x: number, y: number, w: number, h: number, r: number, color: RGB, alpha = 255): void {
    const radius = Math.min(r, w / 2, h / 2);
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const cx = xx < radius ? radius - 0.5 : xx >= w - radius ? w - radius - 0.5 : xx;
        const cy = yy < radius ? radius - 0.5 : yy >= h - radius ? h - radius - 0.5 : yy;
        const dx = xx - cx;
        const dy = yy - cy;
        if (dx * dx + dy * dy <= radius * radius) this.set(x + xx, y + yy, color, alpha);
      }
    }
  }

  strokeRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    color: RGB,
    width = 1,
    alpha = 255,
  ): void {
    const outerR = Math.min(r, w / 2, h / 2);
    const innerW = w - width * 2;
    const innerH = h - width * 2;
    const innerR = Math.max(0, outerR - width);
    const inside = (px: number, py: number, rw: number, rh: number, rr: number): boolean => {
      if (px < 0 || py < 0 || px >= rw || py >= rh) return false;
      const rad = Math.min(rr, rw / 2, rh / 2);
      const dx = px < rad ? rad - px : px > rw - rad ? px - (rw - rad) : 0;
      const dy = py < rad ? rad - py : py > rh - rad ? py - (rh - rad) : 0;
      if (dx > 0 && dy > 0) return dx * dx + dy * dy <= rad * rad;
      return true;
    };
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        if (!inside(xx, yy, w, h, outerR)) continue;
        if (innerW > 0 && innerH > 0 && inside(xx - width, yy - width, innerW, innerH, innerR)) continue;
        this.set(x + xx, y + yy, color, alpha);
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, color: RGB, alpha = 255): void {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) this.set(x, y, color, alpha);
      }
    }
  }

  fillPolygon(points: Array<[number, number]>, color: RGB, alpha = 255): void {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of points) {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const xs: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const [x1, y1] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        if ((y1 <= y + 0.5 && y2 > y + 0.5) || (y2 <= y + 0.5 && y1 > y + 0.5)) {
          xs.push(x1 + ((y + 0.5 - y1) / (y2 - y1)) * (x2 - x1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        for (let x = Math.round(xs[i]); x <= Math.round(xs[i + 1]); x++) {
          this.set(x, y, color, alpha);
        }
      }
    }
  }

  textWidth(text: string, scale = 2, spacing = 1): number {
    const n = [...text].length;
    return n === 0 ? 0 : (n * 5 + (n - 1) * spacing) * scale;
  }

  drawText(
    text: string,
    x: number,
    y: number,
    color: RGB,
    scale = 2,
    align: TextAlign = "left",
    alpha = 255,
    preserveCase = false,
  ): void {
    const rendered = preserveCase ? text : text.toUpperCase();
    const w = this.textWidth(rendered, scale);
    let startX = x;
    if (align === "center") startX = x - w / 2;
    if (align === "right") startX = x - w;
    let cursor = startX;
    for (const ch of rendered) {
      const glyph = FONT[ch] ?? FONT[ch.toUpperCase()] ?? FONT["?"];
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (glyph[gy][gx] === "1") {
            this.fillRect(cursor + gx * scale, y + gy * scale, scale, scale, color, alpha);
          }
        }
      }
      cursor += (5 + 1) * scale;
    }
  }

  toPng(): Buffer {
    return encodePng(this.width, this.height, this.data);
  }
}
