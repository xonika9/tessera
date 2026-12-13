import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio, hexToRgb, type Rgb } from "#app/shared/color";
import { BUILTIN_THEMES, type ThemeDefinition } from "#app/shared/themes";

interface Rgba extends Rgb {
  a: number;
}

function parseColor(value: string): Rgba {
  const text = value.trim();
  if (text === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const hex = text.startsWith("#") ? hexToRgb(text) : null;
  if (hex) return { ...hex, a: 1 };
  const match = text.match(/rgba?\(([^)]+)\)/);
  if (!match?.[1]) throw new Error(`unsupported color: ${value}`);
  const [r = 0, g = 0, b = 0, a = 1] = match[1].split(",").map(Number);
  return { r, g, b, a };
}

/** `top` painted over `bottom`. */
function over(top: Rgba, bottom: Rgba): Rgba {
  const mix = (a: number, b: number) => a * top.a + b * (1 - top.a);
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: 1 };
}

/** The flat background color plus every gradient stop: the worst case lies at one of them. */
function backgroundStops(theme: ThemeDefinition): Rgba[] {
  const image = theme.vars["--theme-background-image"].match(/#[0-9a-f]{6}/gi) ?? [];
  return [theme.vars["--theme-background-color"], ...image].map(parseColor);
}

const worst = (values: number[]) => Math.min(...values);

/** `opacity` of the inactive top-bar items, read from the stylesheet that ships. */
function inactiveTabOpacity(): number {
  const css = readFileSync(new URL("../shared/styles.css", import.meta.url), "utf8");
  const block = css.match(/\.topbar-item\s*\{([^}]*)\}/)?.[1] ?? "";
  const opacity = block.match(/opacity:\s*([\d.]+)/)?.[1];
  if (!opacity) throw new Error("`.topbar-item` has no opacity");
  return Number(opacity);
}

describe("keyboard focus ring", () => {
  for (const theme of BUILTIN_THEMES) {
    it(`${theme.id}: the outer ring has 3:1 against every background stop`, () => {
      const ring = parseColor(theme.vars["--theme-focus-ring-color"]);
      const inner = parseColor(theme.vars["--theme-focus-ring-inner-color"]);
      const stops = backgroundStops(theme);
      expect(worst(stops.map((stop) => contrastRatio(ring, stop)))).toBeGreaterThanOrEqual(3);
      // The two tones also separate from each other, so one of them shows on any wallpaper.
      expect(contrastRatio(ring, inner)).toBeGreaterThanOrEqual(3);
    });
  }
});

describe("inactive top-bar tabs", () => {
  const opacity = inactiveTabOpacity();

  for (const theme of BUILTIN_THEMES) {
    it(`${theme.id}: text at ${opacity} opacity has 4.5:1 on the top bar`, () => {
      const text = parseColor(theme.vars["--theme-text-color"]);
      const overlay = parseColor(theme.vars["--theme-overlay-color"]);
      const ratios = backgroundStops(theme).map((stop) => {
        const bar = over(overlay, stop);
        return contrastRatio(over({ ...text, a: opacity }, bar), bar);
      });
      expect(worst(ratios)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

/** A custom property's `oklch(L 0 0)` lightness (neutral grays) from the block that declares it. */
function grayToken(block: RegExp, name: string): Rgba {
  const css = readFileSync(new URL("../shared/styles.css", import.meta.url), "utf8");
  const body = css.match(block)?.[1] ?? "";
  const lightness = body.match(new RegExp(`--${name}:\\s*oklch\\(([\\d.]+) 0 0\\)`))?.[1];
  if (!lightness) throw new Error(`--${name} is not a neutral oklch gray`);
  // Neutral oklch: linear light = L³; encode to sRGB.
  const linear = Number(lightness) ** 3;
  const encoded = linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
  const v = encoded * 255;
  return { r: v, g: v, b: v, a: 1 };
}

describe("secondary text in the search list and settings", () => {
  // The highlighted search row and the settings sidebar sit on `--muted`.
  it("light: muted text has 4.5:1 on the muted surface (highlighted row)", () => {
    const text = grayToken(/:root\s*\{([^}]*)\}/, "muted-foreground");
    const surface = grayToken(/:root\s*\{([^}]*)\}/, "muted");
    expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(4.5);
  });

  it("dark: muted text has 4.5:1 on the muted surface (highlighted row)", () => {
    const text = grayToken(/\n\.dark\s*\{([^}]*)\}/, "muted-foreground");
    const surface = grayToken(/\n\.dark\s*\{([^}]*)\}/, "muted");
    expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(4.5);
  });
});
