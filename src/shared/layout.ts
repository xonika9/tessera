import type { TesseraConfig } from "#app/shared/config";

export type IconSize = TesseraConfig["icons"]["size"];

export const ICON_SIZES: Record<IconSize, number> = {
  small: 64,
  medium: 80,
  large: 96,
};

export interface TileMetrics {
  icon: number;
  width: number;
  height: number;
}

/** Tile outer box from `docs/DESIGN_TOKENS.md`: icon + 40px wide, icon + 60px tall. */
export function tileMetrics(size: IconSize): TileMetrics {
  const icon = ICON_SIZES[size];
  return { icon, width: icon + 40, height: icon + 60 };
}

/** Grid never grows wider than `maxColumns` tiles plus the gaps between them. */
export function gridMaxWidth(layout: TesseraConfig["layout"], tileWidth: number): number {
  const columns = Math.max(1, layout.maxColumns);
  return columns * tileWidth + (columns - 1) * layout.columnGap;
}
