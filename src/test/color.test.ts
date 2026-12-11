import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  FALLBACK_TILE_COLORS,
  fallbackColorForHost,
  hexToRgb,
  LIGHT_TILE_COLOR,
  normalizeTileColor,
  pickDominantColor,
  pickTileStyle,
  readableTextColor,
  rgbToHsl,
  withOpacity,
} from "#app/shared/color";

const WHITE = { r: 255, g: 255, b: 255 };

function pixels(...entries: [number, number, number, number, number][]): number[] {
  const out: number[] = [];
  for (const [r, g, b, a, count] of entries) {
    for (let i = 0; i < count; i++) out.push(r, g, b, a);
  }
  return out;
}

/** Square RGBA image painted by `paint(x, y)`; `null` = transparent pixel. */
function image(size: number, paint: (x: number, y: number) => [number, number, number] | null) {
  const out: number[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const color = paint(x, y);
      out.push(...(color ?? [0, 0, 0]), color ? 255 : 0);
    }
  }
  return out;
}

const within = (x: number, y: number, cx: number, cy: number, r: number) =>
  (x - cx) ** 2 + (y - cy) ** 2 <= r * r;

describe("pickDominantColor", () => {
  it("picks the color covering the largest area, not the most saturated accent", () => {
    const data = pixels([40, 90, 200, 255, 60], [230, 30, 30, 255, 12]);
    expect(pickDominantColor(data)).toBe("#285ac8");
  });

  it("ignores transparent pixels", () => {
    const data = pixels([0, 120, 255, 0, 100], [20, 160, 80, 255, 4]);
    expect(pickDominantColor(data)).toBe("#14a050");
  });

  it("falls back to neutrals for monochrome icons and null for empty images", () => {
    expect(pickDominantColor(pixels([20, 20, 20, 255, 10]))).toBe("#141414");
    expect(pickDominantColor(pixels([10, 10, 10, 0, 10]))).toBeNull();
  });
});

describe("pickTileStyle", () => {
  it("paints a black icon with a small red dot as a graphite tile", () => {
    // Black square with a white glyph stroke and a small red notification dot.
    const data = image(32, (x, y) => {
      if (within(x, y, 26, 6, 3)) return [235, 40, 40];
      if (Math.abs(x - y) <= 1 && x > 6 && x < 26) return [255, 255, 255];
      return [8, 8, 8];
    });
    // Pure black field → the darkest graphite of the allowed #0e0e0e–#1a1a1a range.
    expect(pickTileStyle(data)).toEqual({ tone: "dark", color: "#0e0e0e" });
  });

  it("matches a graphite icon background so its square blends into the tile", () => {
    const data = image(32, (x, y) =>
      x > 10 && x < 20 && y > 10 && y < 20 ? [255, 255, 255] : [27, 27, 27],
    );
    expect(pickTileStyle(data)).toEqual({ tone: "dark", color: "#1a1a1a" });
  });

  it("keeps the large blue field when a red play button sits in the center", () => {
    const data = image(32, (x, y) => (within(x, y, 16, 16, 6) ? [225, 35, 35] : [0, 119, 255]));
    const style = pickTileStyle(data);
    expect(style?.tone).toBe("color");
    const hue = rgbToHsl(hexToRgb(style?.color ?? "") ?? WHITE).h;
    expect(hue).toBeGreaterThan(200);
    expect(hue).toBeLessThan(230);
  });

  it("gives a dark monochrome logo on a transparent or white backdrop a white tile", () => {
    const onTransparent = image(32, (x, y) =>
      within(x, y, 16, 16, 12) && !within(x, y, 16, 16, 7) ? [16, 16, 16] : null,
    );
    const onWhite = image(32, (x, y) =>
      within(x, y, 16, 16, 12) && !within(x, y, 16, 16, 7) ? [16, 16, 16] : [255, 255, 255],
    );
    expect(pickTileStyle(onTransparent)).toEqual({ tone: "light", color: LIGHT_TILE_COLOR });
    expect(pickTileStyle(onWhite)).toEqual({ tone: "light", color: LIGHT_TILE_COLOR });
  });

  it("gives a light square icon with a small colored mark a white tile", () => {
    const data = image(32, (x, y) => (within(x, y, 16, 16, 4) ? [244, 128, 36] : [250, 250, 250]));
    expect(pickTileStyle(data)?.tone).toBe("light");
  });

  it("returns null when nothing is opaque", () => {
    expect(pickTileStyle(image(8, () => null))).toBeNull();
  });
});

describe("tile colors", () => {
  it("clamps lightness so the favicon disc and white text stay visible", () => {
    const fromWhite = rgbToHsl(hexToRgb(normalizeTileColor("#fafafa")) ?? WHITE);
    const fromBlack = rgbToHsl(hexToRgb(normalizeTileColor("#000000")) ?? WHITE);
    expect(fromWhite.l).toBeLessThanOrEqual(0.53);
    expect(fromBlack.l).toBeGreaterThanOrEqual(0.29);
  });

  it("keeps white text readable on every fallback color", () => {
    for (const color of FALLBACK_TILE_COLORS) {
      expect(contrastRatio(hexToRgb(color) ?? WHITE, WHITE)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("maps a host to a stable fallback color", () => {
    expect(fallbackColorForHost("example.org")).toBe(fallbackColorForHost("example.org"));
    expect(FALLBACK_TILE_COLORS).toContain(fallbackColorForHost("wiki.internal"));
  });
});

describe("helpers", () => {
  it("formats rgba with clamped opacity", () => {
    expect(withOpacity("#ffffff", 0.85)).toBe("rgba(255, 255, 255, 0.85)");
    expect(withOpacity("#abc", 2)).toBe("rgba(170, 187, 204, 1)");
  });

  it("picks readable text for a background", () => {
    expect(readableTextColor("#ffffff")).toBe("#202124");
    expect(readableTextColor("#222c3f")).toBe("#ffffff");
  });
});
