import { type Rgb, relativeLuminance } from "#app/shared/color";

/** Which text color reads on the background: white text (`light`) or dark text (`dark`). */
export type TextTone = "light" | "dark";

/** The two text colors `textColorMode` can force (kept in sync with `appearance.ts`). */
const LIGHT_TEXT: Rgb = { r: 255, g: 255, b: 255 };
const DARK_TEXT: Rgb = { r: 32, g: 33, b: 36 };

/** A horizontal band of the page as fractions of its height (`0` = top, `1` = bottom). */
export interface Band {
  top: number;
  bottom: number;
}

/** Top bar, grid labels, and dock: every place the themed text is drawn over the background. */
export function textBands(viewportHeight: number, topbarPx: number, dockPx: number): Band[] {
  const height = Math.max(viewportHeight, 1);
  const top = Math.min(topbarPx / height, 0.4);
  const dock = Math.min(dockPx / height, 0.4);
  const bands: Band[] = [
    { top: 0, bottom: top },
    { top, bottom: 1 - dock },
  ];
  if (dock > 0) bands.push({ top: 1 - dock, bottom: 1 });
  return bands;
}

/**
 * Mean relative luminance (0 black … 1 white) of the rows of an RGBA image that lie in `band`.
 * Averaged in linear light, like the contrast formula itself.
 */
export function bandLuminance(
  data: ArrayLike<number>,
  width: number,
  height: number,
  band: Band,
): number {
  const first = Math.min(height - 1, Math.max(0, Math.floor(band.top * height)));
  const last = Math.max(first + 1, Math.min(height, Math.ceil(band.bottom * height)));
  let sum = 0;
  let count = 0;
  for (let y = first; y < last; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      sum += relativeLuminance({ r: data[i] ?? 0, g: data[i + 1] ?? 0, b: data[i + 2] ?? 0 });
      count += 1;
    }
  }
  return count === 0 ? 0 : sum / count;
}

function contrastOnLuminance(text: Rgb, luminance: number): number {
  const lighter = Math.max(relativeLuminance(text), luminance);
  const darker = Math.min(relativeLuminance(text), luminance);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Picks the text tone whose worst contrast across the bands is higher. A tie goes to light
 * text, which the theme's dark text shadow supports.
 */
export function pickTextTone(bandLuminances: readonly number[]): TextTone {
  if (bandLuminances.length === 0) return "light";
  const worst = (text: Rgb) =>
    Math.min(...bandLuminances.map((luminance) => contrastOnLuminance(text, luminance)));
  return worst(DARK_TEXT) > worst(LIGHT_TEXT) ? "dark" : "light";
}
