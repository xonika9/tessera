import { describe, expect, it } from "vitest";
import { effectiveTextTone, resolveColorScheme, resolveRootVars } from "#app/shared/appearance";
import { bandLuminance, pickTextTone, textBands } from "#app/shared/backdrop";
import { TesseraConfigSchema } from "#app/shared/config";

/** An RGBA image of `rows` rows of one gray level each. */
function stripes(width: number, grays: number[]): { data: Uint8ClampedArray; height: number } {
  const data = new Uint8ClampedArray(width * grays.length * 4);
  grays.forEach((gray, y) => {
    for (let x = 0; x < width; x++) data.set([gray, gray, gray, 255], (y * width + x) * 4);
  });
  return { data, height: grays.length };
}

describe("text bands", () => {
  it("cover the top bar, the grid, and the dock without gaps", () => {
    const bands = textBands(800, 56, 128);
    expect(bands).toHaveLength(3);
    expect(bands[0]).toEqual({ top: 0, bottom: 56 / 800 });
    expect(bands[1]?.top).toBe(56 / 800);
    expect(bands[1]?.bottom).toBe(bands[2]?.top);
    expect(bands[2]?.bottom).toBe(1);
  });

  it("skips the dock band when there is no dock", () => {
    expect(textBands(800, 56, 0)).toHaveLength(2);
  });
});

describe("bandLuminance", () => {
  it("averages only the rows inside the band", () => {
    const { data, height } = stripes(4, [0, 0, 255, 255]);
    expect(bandLuminance(data, 4, height, { top: 0, bottom: 0.5 })).toBe(0);
    expect(bandLuminance(data, 4, height, { top: 0.5, bottom: 1 })).toBeCloseTo(1, 5);
    expect(bandLuminance(data, 4, height, { top: 0, bottom: 1 })).toBeCloseTo(0.5, 5);
  });

  it("always reads at least one row", () => {
    const { data, height } = stripes(2, [255, 0]);
    expect(bandLuminance(data, 2, height, { top: 0.99, bottom: 1 })).toBe(0);
  });
});

describe("pickTextTone", () => {
  it("picks light text on dark backgrounds and dark text on light ones", () => {
    expect(pickTextTone([0.02, 0.03, 0.05])).toBe("light");
    expect(pickTextTone([0.9, 0.85, 0.95])).toBe("dark");
  });

  it("switches near the luminance where both texts have equal contrast", () => {
    expect(pickTextTone([0.18])).toBe("light");
    expect(pickTextTone([0.26])).toBe("dark");
  });

  it("judges by the worst band, so one dark region keeps light text readable there", () => {
    // Dark top bar, light grid: white text fails on the grid (1.2:1) and dark text on the bar.
    // Light wins only when its worst case beats dark's worst case.
    expect(pickTextTone([0.01, 0.9])).toBe("light");
    expect(pickTextTone([0.4, 0.9])).toBe("dark");
  });

  it("defaults to light without any measurement", () => {
    expect(pickTextTone([])).toBe("light");
  });
});

describe("auto text color", () => {
  const config = (theme: Record<string, unknown>) => TesseraConfigSchema.parse({ theme });

  it("follows the measured tone on a wallpaper or solid color", () => {
    for (const backgroundSource of ["file", "color"]) {
      const auto = config({ id: "default-dark", backgroundSource });
      expect(effectiveTextTone(auto, "dark")).toBe("dark");
      expect(effectiveTextTone(auto, "light")).toBe("light");
      expect(effectiveTextTone(auto, null)).toBeNull();
      const vars = resolveRootVars(auto, "dark");
      expect(vars["--theme-text-color"]).toBe("#202124");
      // Dark text over a wallpaper gets the soft white halo.
      expect(vars["--theme-text-shadow"]).toContain("255, 255, 255");
    }
  });

  it("keeps the theme's own text on the theme's own background", () => {
    const onTheme = config({ id: "default-dark", backgroundSource: "theme" });
    expect(effectiveTextTone(onTheme, "dark")).toBeNull();
    expect(resolveRootVars(onTheme, "dark")["--theme-text-color"]).toBe("#ffffff");
  });

  it("lets an explicit Light or Dark win over the measurement", () => {
    const forced = config({ backgroundSource: "file", textColorMode: "light" });
    expect(effectiveTextTone(forced, "dark")).toBe("light");
    expect(resolveRootVars(forced, "dark")["--theme-text-color"]).toBe("#ffffff");
    const dark = config({ backgroundSource: "file", textColorMode: "dark" });
    expect(effectiveTextTone(dark, "light")).toBe("dark");
  });
});

describe("resolveColorScheme", () => {
  const scheme = (theme: Record<string, unknown>, tone: "light" | "dark" | null = null) =>
    resolveColorScheme(TesseraConfigSchema.parse({ theme }), tone);

  it("is dark for themes with light text and light for themes with dark text", () => {
    expect(scheme({ id: "default-dark" })).toBe("dark");
    expect(scheme({ id: "graphite" })).toBe("dark");
    expect(scheme({ id: "ocean" })).toBe("dark");
    expect(scheme({ id: "default-white" })).toBe("light");
    expect(scheme({ id: "mint" })).toBe("light");
  });

  it("follows the text over a wallpaper", () => {
    expect(scheme({ id: "default-dark", backgroundSource: "file" }, "dark")).toBe("light");
    expect(scheme({ id: "default-white", backgroundSource: "file" }, "light")).toBe("dark");
    expect(scheme({ id: "default-white", textColorMode: "light" })).toBe("dark");
  });
});
