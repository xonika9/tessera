/**
 * Built-in clean-room themes. Every theme is a flat set of CSS custom
 * properties applied to `:root`; components only read the variables.
 */
export type ThemeKind = "light" | "grey" | "dark" | "color";

export interface ThemeDefinition {
  id: string;
  name: string;
  kind: ThemeKind;
  vars: Record<ThemeVar, string>;
}

export type ThemeVar =
  | "--theme-background-color"
  | "--theme-background-image"
  | "--theme-text-color"
  | "--theme-text-shadow"
  | "--theme-icon-border-radius"
  | "--theme-icon-filter"
  | "--theme-overlay-color"
  | "--theme-overlay-color-hover"
  | "--theme-dock-background-color"
  | "--theme-dock-box-shadow"
  | "--theme-icon-folder-color"
  | "--theme-icon-folder-background-color"
  | "--theme-focus-ring-color"
  | "--theme-selection-color";

const LIGHT_BASE: Record<ThemeVar, string> = {
  "--theme-background-color": "#ffffff",
  "--theme-background-image": "none",
  "--theme-text-color": "#202124",
  "--theme-text-shadow": "none",
  "--theme-icon-border-radius": "7px",
  "--theme-icon-filter": "drop-shadow(3px 3px 3px rgba(24, 34, 66, 0.1))",
  "--theme-overlay-color": "rgba(0, 0, 0, 0.04)",
  "--theme-overlay-color-hover": "rgba(0, 0, 0, 0.07)",
  "--theme-dock-background-color": "rgba(34, 44, 63, 0.07)",
  "--theme-dock-box-shadow": "0 0 4px 4px rgba(0, 0, 0, 0.03)",
  "--theme-icon-folder-color": "#ffffff",
  "--theme-icon-folder-background-color": "#e91e63",
  "--theme-focus-ring-color": "#3367d6",
  "--theme-selection-color": "rgba(51, 103, 214, 0.16)",
};

const DARK_BASE: Record<ThemeVar, string> = {
  ...LIGHT_BASE,
  "--theme-background-color": "#5f6368",
  "--theme-text-color": "#ffffff",
  "--theme-text-shadow": "0 1px 2px rgba(0, 0, 0, 0.45), 0 0 8px rgba(0, 0, 0, 0.28)",
  "--theme-overlay-color": "rgba(255, 255, 255, 0.06)",
  "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.12)",
  "--theme-dock-background-color": "rgba(34, 44, 63, 0.12)",
  "--theme-focus-ring-color": "#8ab4f8",
  "--theme-selection-color": "rgba(138, 180, 248, 0.26)",
};

export const BUILTIN_THEMES: ThemeDefinition[] = [
  { id: "default-white", name: "Default White", kind: "light", vars: { ...LIGHT_BASE } },
  {
    id: "paper",
    name: "Paper",
    kind: "light",
    vars: {
      ...LIGHT_BASE,
      "--theme-background-color": "#f7f3ec",
      "--theme-text-color": "#3b3631",
      "--theme-overlay-color": "rgba(80, 60, 30, 0.05)",
      "--theme-overlay-color-hover": "rgba(80, 60, 30, 0.09)",
      "--theme-dock-background-color": "rgba(80, 60, 30, 0.07)",
      "--theme-icon-folder-background-color": "#d4572a",
    },
  },
  {
    id: "default-grey",
    name: "Default Grey",
    kind: "grey",
    vars: {
      ...LIGHT_BASE,
      "--theme-background-color": "#f1f3f4",
      "--theme-overlay-color": "rgba(0, 0, 0, 0.05)",
      "--theme-overlay-color-hover": "rgba(0, 0, 0, 0.09)",
      "--theme-dock-background-color": "rgba(34, 44, 63, 0.08)",
    },
  },
  {
    id: "stone",
    name: "Stone",
    kind: "grey",
    vars: {
      ...LIGHT_BASE,
      "--theme-background-color": "#cfd3d7",
      "--theme-background-image": "linear-gradient(180deg, #d9dcdf 0%, #c3c8cd 100%)",
      "--theme-text-color": "#1f2328",
      "--theme-overlay-color": "rgba(255, 255, 255, 0.28)",
      "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.4)",
      "--theme-dock-background-color": "rgba(34, 44, 63, 0.1)",
      "--theme-icon-border-radius": "8px",
    },
  },
  { id: "default-dark", name: "Default Dark", kind: "dark", vars: { ...DARK_BASE } },
  {
    id: "graphite",
    name: "Graphite",
    kind: "dark",
    vars: {
      ...DARK_BASE,
      "--theme-background-color": "#2b2d31",
      "--theme-text-color": "#e8eaed",
      "--theme-overlay-color": "rgba(255, 255, 255, 0.05)",
      "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.1)",
      "--theme-dock-background-color": "rgba(0, 0, 0, 0.25)",
      "--theme-icon-filter": "drop-shadow(2px 3px 4px rgba(0, 0, 0, 0.35))",
    },
  },
  {
    id: "midnight",
    name: "Midnight",
    kind: "dark",
    vars: {
      ...DARK_BASE,
      "--theme-background-color": "#141a2e",
      "--theme-background-image":
        "radial-gradient(ellipse at 50% 0%, #26335a 0%, #141a2e 60%, #0d1120 100%)",
      "--theme-text-color": "#e6e9f2",
      "--theme-overlay-color": "rgba(255, 255, 255, 0.05)",
      "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.1)",
      "--theme-dock-background-color": "rgba(0, 0, 0, 0.3)",
      "--theme-icon-filter": "drop-shadow(2px 3px 4px rgba(0, 0, 0, 0.4))",
      "--theme-icon-border-radius": "12px",
    },
  },
  {
    id: "ocean",
    name: "Ocean",
    kind: "color",
    vars: {
      ...DARK_BASE,
      "--theme-background-color": "#1e5f8c",
      "--theme-background-image": "linear-gradient(160deg, #174b75 0%, #1e6f96 50%, #2c9499 100%)",
      "--theme-dock-background-color": "rgba(6, 26, 44, 0.25)",
      "--theme-icon-filter": "drop-shadow(2px 3px 4px rgba(4, 20, 36, 0.3))",
    },
  },
  {
    id: "forest",
    name: "Forest",
    kind: "color",
    vars: {
      ...DARK_BASE,
      "--theme-background-color": "#2d5a45",
      "--theme-background-image": "linear-gradient(170deg, #1f4434 0%, #2f604a 55%, #4f7d58 100%)",
      "--theme-dock-background-color": "rgba(8, 24, 16, 0.25)",
      "--theme-icon-folder-background-color": "#e0803a",
      "--theme-icon-filter": "drop-shadow(2px 3px 4px rgba(6, 20, 12, 0.3))",
    },
  },
  {
    id: "sunset",
    name: "Sunset",
    kind: "color",
    vars: {
      ...DARK_BASE,
      "--theme-background-color": "#b8506a",
      "--theme-background-image": "linear-gradient(160deg, #e07a4a 0%, #c8566a 50%, #7d3f78 100%)",
      "--theme-text-shadow": "0 1px 2px rgba(40, 10, 30, 0.5), 0 0 8px rgba(40, 10, 30, 0.3)",
      "--theme-dock-background-color": "rgba(50, 14, 40, 0.22)",
      "--theme-icon-folder-background-color": "#6a3fb5",
      "--theme-icon-filter": "drop-shadow(2px 3px 4px rgba(50, 14, 40, 0.3))",
      "--theme-icon-border-radius": "14px",
    },
  },
  {
    id: "lavender",
    name: "Lavender",
    kind: "color",
    vars: {
      ...LIGHT_BASE,
      "--theme-background-color": "#c9c0ec",
      "--theme-background-image": "linear-gradient(160deg, #e3dcf7 0%, #c9c0ec 55%, #b3a6e2 100%)",
      "--theme-text-color": "#2a2346",
      "--theme-overlay-color": "rgba(255, 255, 255, 0.3)",
      "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.45)",
      "--theme-dock-background-color": "rgba(42, 35, 70, 0.1)",
      "--theme-icon-folder-background-color": "#7a4fd1",
      "--theme-icon-border-radius": "12px",
    },
  },
];

export const DEFAULT_THEME_ID = "default-dark";

export function getTheme(id: string): ThemeDefinition {
  return (
    BUILTIN_THEMES.find((theme) => theme.id === id) ??
    (BUILTIN_THEMES.find((theme) => theme.id === DEFAULT_THEME_ID) as ThemeDefinition)
  );
}
