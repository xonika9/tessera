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

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function hexToRgb(hex: string): Rgb | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) return null;
  let value = match[1];
  if (value.length === 3) {
    value = value
      .split("")
      .map((ch) => ch + ch)
      .join("");
  }
  const num = Number.parseInt(value, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function rgbToHex({ r, g, b }: Rgb): string {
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

export function hslToRgb({ h, s, l }: Hsl): Rgb {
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

export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Text color (dark or white) that reads best on the given background. */
export function readableTextColor(backgroundHex: string): "#ffffff" | "#202124" {
  const bg = hexToRgb(backgroundHex);
  if (!bg) return "#ffffff";
  const white = contrastRatio(bg, { r: 255, g: 255, b: 255 });
  const dark = contrastRatio(bg, { r: 32, g: 33, b: 36 });
  return white >= dark ? "#ffffff" : "#202124";
}

/**
 * Picks a representative color from RGBA pixel data. Colors are bucketed and
 * scored by frequency weighted towards saturation, so a small accent beats a
 * large neutral backdrop; near-white/near-black pixels count only when nothing
 * else is present. Returns `null` when the image has no opaque pixels.
 */
export function pickDominantColor(data: ArrayLike<number>): string | null {
  type Bucket = { count: number; r: number; g: number; b: number; score: number };
  const vivid = new Map<number, Bucket>();
  const neutral = new Map<number, Bucket>();

  for (let i = 0; i + 3 < data.length; i += 4) {
    const a = data[i + 3] ?? 0;
    if (a < 128) continue;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const { s, l } = rgbToHsl({ r, g, b });
    const isNeutral = l > 0.94 || l < 0.06 || s < 0.12;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const target = isNeutral ? neutral : vivid;
    const bucket = target.get(key) ?? { count: 0, r: 0, g: 0, b: 0, score: 0 };
    bucket.count += 1;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    bucket.score += isNeutral ? 1 : 0.4 + s;
    target.set(key, bucket);
  }

  const best = (map: Map<number, Bucket>) => {
    let winner: Bucket | null = null;
    for (const bucket of map.values()) {
      if (!winner || bucket.score > winner.score) winner = bucket;
    }
    return winner;
  };

  const winner = best(vivid) ?? best(neutral);
  if (!winner) return null;
  return rgbToHex({
    r: winner.r / winner.count,
    g: winner.g / winner.count,
    b: winner.b / winner.count,
  });
}

/**
 * Adjusts an extracted favicon color into a tile background: lightness is
 * clamped so the light favicon disc and white text stay visible on top of it.
 */
export function normalizeTileColor(hex: string): string {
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

export function hashString(value: string): number {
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
