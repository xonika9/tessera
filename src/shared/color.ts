export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Hsl {
  h: number;
  s: number;
  l: number;
}

/** The two text colors used over arbitrary backgrounds. */
export const LIGHT_TEXT_HEX = "#ffffff" as const;
export const DARK_TEXT_HEX = "#202124" as const;
export const LIGHT_TEXT_RGB: Rgb = { r: 255, g: 255, b: 255 };
export const DARK_TEXT_RGB: Rgb = { r: 32, g: 33, b: 36 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Expands `#abc` / `#AABBCC` (with or without `#`) to lowercase `#rrggbb`; `null` if invalid. */
export function normalizeHexColor(hex: string): string | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) return null;
  let value = match[1].toLowerCase();
  if (value.length === 3) {
    value = value
      .split("")
      .map((ch) => ch + ch)
      .join("");
  }
  return `#${value}`;
}

export function hexToRgb(hex: string): Rgb | null {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return null;
  const num = Number.parseInt(normalized.slice(1), 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgbToHex({ r, g, b }: Rgb): string {
  const part = (v: number) =>
    Math.round(clamp(v, 0, 255))
      .toString(16)
      .padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let rgb: [number, number, number];
  if (hp < 1) rgb = [c, x, 0];
  else if (hp < 2) rgb = [x, c, 0];
  else if (hp < 3) rgb = [0, c, x];
  else if (hp < 4) rgb = [0, x, c];
  else if (hp < 5) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  const m = l - c / 2;
  return { r: (rgb[0] + m) * 255, g: (rgb[1] + m) * 255, b: (rgb[2] + m) * 255 };
}

/** `#rrggbb` + opacity → `rgba(...)`; invalid colors fall back to transparent black. */
export function withOpacity(hex: string, opacity: number): string {
  const rgb = hexToRgb(hex) ?? { r: 0, g: 0, b: 0 };
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clamp(opacity, 0, 1)})`;
}

export function relativeLuminance({ r, g, b }: Rgb): number {
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio of two relative luminances. */
export function luminanceContrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  return luminanceContrast(relativeLuminance(a), relativeLuminance(b));
}

export function readableTextColor(
  backgroundHex: string,
): typeof LIGHT_TEXT_HEX | typeof DARK_TEXT_HEX {
  const bg = hexToRgb(backgroundHex);
  if (!bg) return LIGHT_TEXT_HEX;
  const light = contrastRatio(bg, LIGHT_TEXT_RGB);
  const dark = contrastRatio(bg, DARK_TEXT_RGB);
  return light >= dark ? LIGHT_TEXT_HEX : DARK_TEXT_HEX;
}

type PixelClass = "dark" | "light" | "grey" | "vivid";

function classifyPixel(r: number, g: number, b: number): { kind: PixelClass; hsl: Hsl } {
  const hsl = rgbToHsl({ r, g, b });
  // Not HSL lightness, so saturated darks (navy) still count as colored.
  const perceivedLightness = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (perceivedLightness < 0.12 || (hsl.s < 0.2 && perceivedLightness < 0.2))
    return { kind: "dark", hsl };
  if (perceivedLightness > 0.88) return { kind: "light", hsl };
  if (hsl.s < 0.16 || hsl.l > 0.95) return { kind: "grey", hsl };
  return { kind: "vivid", hsl };
}

/**
 * Dominant chromatic color by **area**: vivid pixels are grouped into 24 hue
 * sectors (×3 lightness bands) and the largest group wins, so a small red dot
 * cannot outvote a large blue field. Falls back to the average neutral when
 * the image has no colored pixels; `null` when nothing is opaque. With
 * `neutralOnly`, vivid pixels are ignored and only the neutral average is returned.
 */
function pickDominantColor(
  data: ArrayLike<number>,
  options: { neutralOnly?: boolean } = {},
): string | null {
  type Bucket = { count: number; r: number; g: number; b: number };
  const vivid = new Map<number, Bucket>();
  const neutral: Bucket = { count: 0, r: 0, g: 0, b: 0 };

  for (let i = 0; i + 3 < data.length; i += 4) {
    if ((data[i + 3] ?? 0) < 128) continue;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const { kind, hsl } = classifyPixel(r, g, b);
    if (kind === "vivid" && options.neutralOnly) continue;
    let bucket = neutral;
    if (kind === "vivid") {
      const key = Math.floor(hsl.h / 15) * 3 + Math.min(2, Math.floor(hsl.l * 3));
      bucket = vivid.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
      vivid.set(key, bucket);
    }
    bucket.count += 1;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
  }

  let winner: Bucket | null = null;
  for (const bucket of vivid.values()) {
    if (!winner || bucket.count > winner.count) winner = bucket;
  }
  winner ??= neutral.count > 0 ? neutral : null;
  if (!winner) return null;
  return rgbToHex({
    r: winner.r / winner.count,
    g: winner.g / winner.count,
    b: winner.b / winner.count,
  });
}

/**
 * Which color a favicon's tile gets:
 * - `color`: the favicon's dominant color;
 * - `dark`: graphite, for icons that are mostly black (dark app-style squares);
 * - `light`: white, for white/light square icons and dark monochrome logos on a
 *   transparent or white background.
 */
export type TileTone = "color" | "dark" | "light";

export interface TileStyle {
  tone: TileTone;
  color: string;
}

/** Graphite range for `dark` tiles: the icon's own black is matched so its edges blend in. */
const DARK_TILE_RANGE = [0x0e, 0x1a] as const;
export const LIGHT_TILE_COLOR = "#ffffff";

/** Share of opaque pixels that must be colored before the favicon's color paints the tile. */
const MIN_VIVID_SHARE = 0.22;

/**
 * Chooses the tile background for a favicon from its RGBA pixels by area:
 * colored icons get their dominant hue, mostly-black icons a graphite tile,
 * light or dark-monochrome icons a white tile. `null` when nothing is opaque.
 */
export function pickTileStyle(data: ArrayLike<number>): TileStyle | null {
  const counts = { dark: 0, light: 0, grey: 0, vivid: 0 };
  let total = 0;
  let darkSum = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    total += 1;
    if ((data[i + 3] ?? 0) < 128) continue;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const { kind } = classifyPixel(r, g, b);
    counts[kind] += 1;
    if (kind === "dark") darkSum += (r + g + b) / 3;
  }
  const opaque = counts.dark + counts.light + counts.grey + counts.vivid;
  if (opaque === 0) return null;

  if (counts.vivid / opaque >= MIN_VIVID_SHARE) {
    const dominant = pickDominantColor(data);
    if (dominant) return { tone: "color", color: normalizeTileColor(dominant) };
  }

  const coverage = opaque / Math.max(total, 1);
  const darkShare = counts.dark / opaque;
  // A dark field that fills most of the icon square (dark app icons) → graphite tile;
  // a dark glyph on a transparent/white backdrop reads best on white.
  const isDarkPlate = darkShare >= 0.5 && coverage >= 0.7;
  if (isDarkPlate) {
    const level = Math.round(clamp(darkSum / counts.dark, DARK_TILE_RANGE[0], DARK_TILE_RANGE[1]));
    return { tone: "dark", color: rgbToHex({ r: level, g: level, b: level }) };
  }
  if (counts.grey > counts.dark + counts.light) {
    const grey = pickDominantColor(data, { neutralOnly: true });
    if (grey) return { tone: "color", color: normalizeTileColor(grey) };
  }
  return { tone: "light", color: LIGHT_TILE_COLOR };
}

/** Points just inside each straight edge (fractions of the side), outside a full circle. */
const PLATE_EDGE_PROBES: [number, number][] = [
  [0.3, 0.06],
  [0.7, 0.06],
  [0.94, 0.3],
  [0.94, 0.7],
  [0.3, 0.94],
  [0.7, 0.94],
  [0.06, 0.3],
  [0.06, 0.7],
];

/**
 * Background color of an icon that fills its whole square with an opaque plate
 * (app-icon style, possibly with rounded corners), or `null` for icons with a
 * transparent backdrop, circles, or glyphs. `data` is RGBA for `size`×`size`.
 */
export function opaquePlateColor(data: ArrayLike<number>, size: number): string | null {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const [fx, fy] of PLATE_EDGE_PROBES) {
    const i = (Math.round(fy * (size - 1)) * size + Math.round(fx * (size - 1))) * 4;
    if ((data[i + 3] ?? 0) < 230) return null;
    r += data[i] ?? 0;
    g += data[i + 1] ?? 0;
    b += data[i + 2] ?? 0;
  }
  const n = PLATE_EDGE_PROBES.length;
  return rgbToHex({ r: r / n, g: g / n, b: b / n });
}

/**
 * Adjusts an extracted favicon color into a tile background: lightness is
 * clamped so the favicon and white text stay visible on top of it.
 */
function normalizeTileColor(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return FALLBACK_TILE_COLORS[0] as string;
  const hsl = rgbToHsl(rgb);
  const s = hsl.s < 0.12 ? hsl.s : clamp(hsl.s, 0.35, 0.85);
  const l = clamp(hsl.l, 0.3, 0.52);
  return rgbToHex(hslToRgb({ h: hsl.h, s, l }));
}

/** Mid-tone palette for domains without a favicon; every entry keeps white text ≥ 4.5:1. */
export const FALLBACK_TILE_COLORS = [
  "#3b6fd4",
  "#2f855a",
  "#b7472a",
  "#7b4fc9",
  "#00796b",
  "#c2185b",
  "#5d6b7a",
  "#a35200",
  "#3949ab",
  "#00838f",
  "#8e3b9e",
  "#4e6b2c",
] as const;

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function fallbackColorForHost(host: string): string {
  const palette = FALLBACK_TILE_COLORS;
  return palette[hashString(host) % palette.length] as string;
}
