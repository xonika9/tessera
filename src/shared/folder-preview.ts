/** Mini-grid of a folder tile: how many columns, and how many children it shows. */
export type PreviewGrid = "1x1" | "2x2" | "3x3";

export interface PreviewPlan {
  grid: PreviewGrid;
  /** Children drawn (the rest are not shown). */
  visible: number;
}

/**
 * The preview grid for a folder with `count` children, given the `Grid 3x3 / 2x2` setting.
 * A sparse folder would leave a 3×3 grid mostly empty and look broken, so up to four children
 * use a 2×2 grid, and a single child stands alone, centered.
 */
export function planFolderPreview(count: number, setting: "2x2" | "3x3"): PreviewPlan {
  if (count <= 1) return { grid: count === 1 ? "1x1" : setting, visible: count };
  if (count <= 4 || setting === "2x2") return { grid: "2x2", visible: Math.min(count, 4) };
  return { grid: "3x3", visible: Math.min(count, 9) };
}
