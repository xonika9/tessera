/**
 * Built-in clean-room themes. Every theme is a flat set of CSS custom
 * properties applied to `:root`; components only read the variables.
 * Themes differ in background, tile shape, text contrast, folder previews,
 * the top bar, and the dock — not just in color.
 */
export type ThemeKind = "light" | "dark" | "color";

/** Tile silhouette: `square` (≤4px corners), `rounded` (7–18px), `circle` (50%). */
export type TileShape = "square" | "rounded" | "circle";

export type ThemeId =
  | "default-white"
  | "default-dark"
  | "graphite"
  | "midnight"
  | "ocean"
  | "forest"
  | "sunset"
  | "lavender"
  | "mint";

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  kind: ThemeKind;
  shape: TileShape;
  vars: Record<ThemeVar, string>;
}

export type ThemeVar =
  | "--theme-background-color"
  | "--theme-background-image"
  | "--theme-text-color"
  | "--theme-text-shadow"
  | "--theme-label-font-weight"
  | "--theme-icon-border-radius"
  | "--theme-icon-filter"
  | "--theme-folder-border-radius"
  | "--theme-folder-box-shadow"
  | "--theme-overlay-color"
  | "--theme-overlay-color-hover"
  | "--theme-topbar-box-shadow"
  | "--theme-topbar-backdrop-filter"
  | "--theme-dock-background-color"
  | "--theme-dock-box-shadow"
  | "--theme-dock-backdrop-filter"
  | "--theme-icon-folder-color"
  | "--theme-icon-folder-background-color"
  | "--theme-focus-ring-color"
  | "--theme-focus-ring-inner-color"
  | "--theme-selection-color";

export const WHITE_TEXT_SHADOW = "0 1px 2px rgba(0, 0, 0, 0.45), 0 0 8px rgba(0, 0, 0, 0.28)";

const LIGHT_BASE: Record<ThemeVar, string> = {
  "--theme-background-color": "#ffffff",
  "--theme-background-image": "none",
  "--theme-text-color": "#202124",
  "--theme-text-shadow": "none",
  "--theme-label-font-weight": "400",
  "--theme-icon-border-radius": "8px",
  "--theme-icon-filter": "drop-shadow(3px 3px 3px rgba(24, 34, 66, 0.1))",
  "--theme-folder-border-radius": "8px",
  "--theme-folder-box-shadow": "inset 0 0 0 1px rgba(32, 33, 36, 0.06)",
  "--theme-overlay-color": "rgba(0, 0, 0, 0.04)",
  "--theme-overlay-color-hover": "rgba(0, 0, 0, 0.07)",
  "--theme-topbar-box-shadow": "none",
  "--theme-topbar-backdrop-filter": "none",
  "--theme-dock-background-color": "rgba(34, 44, 63, 0.07)",
  "--theme-dock-box-shadow": "0 0 4px 4px rgba(0, 0, 0, 0.03)",
  "--theme-dock-backdrop-filter": "none",
  "--theme-icon-folder-color": "#ffffff",
  "--theme-icon-folder-background-color": "#e91e63",
  "--theme-focus-ring-color": "#3367d6",
  "--theme-focus-ring-inner-color": "#ffffff",
  "--theme-selection-color": "rgba(51, 103, 214, 0.16)",
};

/**
 * Keyboard focus is a two-tone ring: `--theme-focus-ring-color` on the outside, this ink just
 * inside it. Together they stay visible on any wallpaper; the outer color alone already has
 * at least 3:1 against the theme's own background (checked in `src/test/a11y-contrast.test.ts`).
 */
const DARK_RING_INNER = "#14161a";

const DARK_BASE: Record<ThemeVar, string> = {
  ...LIGHT_BASE,
  "--theme-background-color": "#5f6368",
  "--theme-text-color": "#ffffff",
  "--theme-text-shadow": WHITE_TEXT_SHADOW,
  "--theme-icon-border-radius": "7px",
  "--theme-folder-border-radius": "7px",
  "--theme-folder-box-shadow": "none",
  "--theme-overlay-color": "rgba(255, 255, 255, 0.06)",
  "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.12)",
  "--theme-dock-background-color": "rgba(34, 44, 63, 0.12)",
  "--theme-focus-ring-color": "#c2d7fb",
  "--theme-focus-ring-inner-color": DARK_RING_INNER,
  "--theme-selection-color": "rgba(138, 180, 248, 0.26)",
};

/** Frosted glass for the top bar and dock of gradient themes. */
const GLASS = "blur(14px) saturate(140%)";

export const BUILTIN_THEMES: ThemeDefinition[] = [
  {
    id: "default-white",
    name: "Default White",
    kind: "light",
    shape: "rounded",
    vars: { ...LIGHT_BASE },
  },
  {
    id: "default-dark",
    name: "Default Dark",
    kind: "dark",
    shape: "rounded",
    vars: { ...DARK_BASE },
  },
  {
    // Near-black, flat and sharp: square tiles, hairline separators instead of shadows.
    id: "graphite",
    name: "Graphite",
    kind: "dark",
    shape: "square",
    vars: {
      ...DARK_BASE,
      "--theme-background-color": "#18191c",
      "--theme-text-color": "#e8eaed",
      "--theme-text-shadow": "none",
      "--theme-label-font-weight": "500",
      "--theme-icon-border-radius": "3px",
      // A hairline glow instead of a shadow keeps black tiles visible on the near-black page.
      "--theme-icon-filter": "drop-shadow(0 0 0.5px rgba(255, 255, 255, 0.55))",
      "--theme-folder-border-radius": "3px",
      "--theme-folder-box-shadow": "inset 0 0 0 1px rgba(255, 255, 255, 0.14)",
      "--theme-overlay-color": "transparent",
      "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.07)",
      "--theme-topbar-box-shadow": "inset 0 -1px 0 rgba(255, 255, 255, 0.1)",
      "--theme-dock-background-color": "rgba(255, 255, 255, 0.03)",
      "--theme-dock-box-shadow": "inset 0 1px 0 rgba(255, 255, 255, 0.1)",
      "--theme-icon-folder-background-color": "#5b8def",
    },
  },
  {
    // Deep navy glow, round tiles, glass top bar and dock.
    id: "midnight",
    name: "Midnight",
    kind: "dark",
    shape: "circle",
    vars: {
      ...DARK_BASE,
      "--theme-background-color": "#141a2e",
      "--theme-background-image":
        "radial-gradient(ellipse at 50% 0%, #2b3a66 0%, #141a2e 60%, #0d1120 100%)",
      "--theme-text-color": "#e6e9f2",
      "--theme-icon-border-radius": "50%",
      "--theme-icon-filter": "drop-shadow(0 4px 8px rgba(0, 0, 0, 0.45))",
      "--theme-folder-border-radius": "28%",
      "--theme-folder-box-shadow": "inset 0 0 0 1px rgba(255, 255, 255, 0.18)",
      "--theme-overlay-color": "rgba(255, 255, 255, 0.05)",
      "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.1)",
      "--theme-topbar-backdrop-filter": GLASS,
      "--theme-dock-background-color": "rgba(255, 255, 255, 0.06)",
      "--theme-dock-box-shadow": "inset 0 1px 0 rgba(255, 255, 255, 0.12)",
      "--theme-dock-backdrop-filter": GLASS,
      "--theme-icon-folder-background-color": "#7c6cf0",
    },
  },
  {
    // Blue-teal gradient, soft large corners, dark glass dock.
    id: "ocean",
    name: "Ocean",
    kind: "color",
    shape: "rounded",
    vars: {
      ...DARK_BASE,
      "--theme-background-color": "#1e5f8c",
      "--theme-background-image": "linear-gradient(160deg, #174b75 0%, #1e6f96 50%, #2c9499 100%)",
      "--theme-icon-border-radius": "16px",
      "--theme-icon-filter": "drop-shadow(2px 4px 6px rgba(4, 20, 36, 0.35))",
      "--theme-folder-border-radius": "16px",
      // Dark enough that the inactive top-bar tabs keep 4.5:1 over the teal end of the gradient.
      "--theme-overlay-color": "rgba(6, 26, 44, 0.3)",
      "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.12)",
      "--theme-dock-background-color": "rgba(6, 26, 44, 0.3)",
      "--theme-dock-box-shadow": "none",
      "--theme-dock-backdrop-filter": GLASS,
      "--theme-icon-folder-background-color": "#ff8a3d",
      "--theme-focus-ring-color": "#ffffff",
    },
  },
  {
    // Green gradient with square tiles and a solid darker top band.
    id: "forest",
    name: "Forest",
    kind: "color",
    shape: "square",
    vars: {
      ...DARK_BASE,
      "--theme-background-color": "#2d5a45",
      "--theme-background-image": "linear-gradient(170deg, #1f4434 0%, #2f604a 55%, #4f7d58 100%)",
      "--theme-text-color": "#f1f5ee",
      "--theme-label-font-weight": "500",
      "--theme-icon-border-radius": "4px",
      "--theme-icon-filter": "drop-shadow(2px 3px 0 rgba(6, 20, 12, 0.35))",
      "--theme-folder-border-radius": "4px",
      "--theme-overlay-color": "rgba(8, 24, 16, 0.35)",
      "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.1)",
      "--theme-dock-background-color": "rgba(8, 24, 16, 0.4)",
      "--theme-dock-box-shadow": "none",
      "--theme-icon-folder-background-color": "#e0803a",
      "--theme-focus-ring-color": "#ffffff",
    },
  },
  {
    // Warm sunset, round tiles, purple folders.
    id: "sunset",
    name: "Sunset",
    kind: "color",
    shape: "circle",
    vars: {
      ...DARK_BASE,
      "--theme-background-color": "#a8455f",
      "--theme-background-image": "linear-gradient(160deg, #dd774a 0%, #c8566a 50%, #7d3f78 100%)",
      "--theme-text-shadow": "0 1px 2px rgba(40, 10, 30, 0.55), 0 0 8px rgba(40, 10, 30, 0.35)",
      "--theme-icon-border-radius": "50%",
      "--theme-icon-filter": "drop-shadow(0 4px 6px rgba(50, 14, 40, 0.35))",
      "--theme-folder-border-radius": "30%",
      "--theme-folder-box-shadow": "inset 0 0 0 2px rgba(255, 255, 255, 0.35)",
      // A plum band: white tabs over the orange end of the gradient need it for 4.5:1.
      "--theme-overlay-color": "rgba(50, 14, 40, 0.4)",
      "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.16)",
      "--theme-dock-background-color": "rgba(50, 14, 40, 0.25)",
      "--theme-dock-box-shadow": "none",
      "--theme-icon-folder-background-color": "#6a3fb5",
      "--theme-focus-ring-color": "#ffffff",
    },
  },
  {
    // Light lilac, extra-round corners, frosted white top bar and dock.
    id: "lavender",
    name: "Lavender",
    kind: "light",
    shape: "rounded",
    vars: {
      ...LIGHT_BASE,
      "--theme-background-color": "#c9c0ec",
      "--theme-background-image": "linear-gradient(160deg, #e3dcf7 0%, #c9c0ec 55%, #b3a6e2 100%)",
      "--theme-text-color": "#2a2346",
      "--theme-label-font-weight": "500",
      "--theme-icon-border-radius": "18px",
      "--theme-icon-filter": "drop-shadow(0 4px 8px rgba(42, 35, 70, 0.18))",
      "--theme-folder-border-radius": "18px",
      "--theme-folder-box-shadow": "inset 0 0 0 1px rgba(255, 255, 255, 0.7)",
      "--theme-overlay-color": "rgba(255, 255, 255, 0.35)",
      "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.45)",
      "--theme-topbar-box-shadow": "0 1px 0 rgba(255, 255, 255, 0.5)",
      "--theme-topbar-backdrop-filter": GLASS,
      "--theme-dock-background-color": "rgba(255, 255, 255, 0.35)",
      "--theme-dock-box-shadow": "0 -1px 0 rgba(255, 255, 255, 0.6)",
      "--theme-dock-backdrop-filter": GLASS,
      "--theme-icon-folder-background-color": "#7a4fd1",
      "--theme-focus-ring-color": "#3a1f8a",
    },
  },
  {
    // Pale mint, round tiles, deep green text, no top-bar band.
    id: "mint",
    name: "Mint",
    kind: "light",
    shape: "circle",
    vars: {
      ...LIGHT_BASE,
      "--theme-background-color": "#d5efe2",
      "--theme-background-image": "linear-gradient(180deg, #e6f6ee 0%, #cdeadc 100%)",
      "--theme-text-color": "#12372a",
      "--theme-label-font-weight": "500",
      "--theme-icon-border-radius": "50%",
      "--theme-icon-filter": "drop-shadow(0 3px 5px rgba(18, 55, 42, 0.18))",
      "--theme-folder-border-radius": "28%",
      "--theme-folder-box-shadow": "inset 0 0 0 2px rgba(18, 55, 42, 0.12)",
      "--theme-overlay-color": "transparent",
      "--theme-overlay-color-hover": "rgba(18, 55, 42, 0.07)",
      "--theme-topbar-box-shadow": "inset 0 -1px 0 rgba(18, 55, 42, 0.12)",
      "--theme-dock-background-color": "rgba(18, 55, 42, 0.08)",
      "--theme-dock-box-shadow": "none",
      "--theme-icon-folder-background-color": "#13896b",
      "--theme-focus-ring-color": "#13896b",
      "--theme-selection-color": "rgba(19, 137, 107, 0.18)",
    },
  },
];

export const DEFAULT_THEME_ID = "default-dark" satisfies ThemeId;

/** Themes removed as near-duplicates map to their closest remaining theme. */
const LEGACY_THEME_IDS: Record<string, ThemeId> = {
  paper: "default-white",
  "default-grey": "default-white",
  stone: "default-white",
};

/** Theme for a persisted id; unknown ids resolve to the default theme. */
export function getTheme(id: string): ThemeDefinition {
  const resolved = LEGACY_THEME_IDS[id] ?? id;
  return (
    BUILTIN_THEMES.find((theme) => theme.id === resolved) ??
    (BUILTIN_THEMES.find((theme) => theme.id === DEFAULT_THEME_ID) as ThemeDefinition)
  );
}
