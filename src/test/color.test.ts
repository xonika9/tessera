import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  FALLBACK_TILE_COLORS,
  fallbackColorForHost,
  hexToRgb,
  normalizeTileColor,
  pickDominantColor,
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

describe("pickDominantColor", () => {
  it("prefers a saturated accent over a larger neutral backdrop", () => {
    const data = pixels([255, 255, 255, 255, 60], [230, 60, 30, 255, 30]);
    expect(pickDominantColor(data)).toBe("#e63c1e");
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
