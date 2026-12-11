export interface ThemeDefinition {
  id: string;
  name: string;
  vars: Record<string, string>;
}

export const BUILTIN_THEMES: ThemeDefinition[] = [
  {
    id: "default-white",
    name: "Default White",
    vars: {
      "--theme-background-color": "#ffffff",
      "--theme-text-color": "#333333",
      "--theme-text-shadow": "none",
      "--theme-icon-border-radius": "5px",
      "--theme-overlay-color": "rgba(0, 0, 0, 0.04)",
      "--theme-overlay-color-hover": "rgba(0, 0, 0, 0.08)",
      "--theme-dock-background-color": "rgba(0, 0, 0, 0.05)",
      "--theme-icon-folder-background-color": "#e91e63",
    },
  },
  {
    id: "default-grey",
    name: "Default Grey",
    vars: {
      "--theme-background-color": "#f1f3f4",
      "--theme-text-color": "#333333",
      "--theme-text-shadow": "none",
      "--theme-icon-border-radius": "5px",
      "--theme-overlay-color": "rgba(0, 0, 0, 0.05)",
      "--theme-overlay-color-hover": "rgba(0, 0, 0, 0.09)",
      "--theme-dock-background-color": "rgba(0, 0, 0, 0.06)",
      "--theme-icon-folder-background-color": "#e91e63",
    },
  },
  {
    id: "default-dark",
    name: "Default Dark",
    vars: {
      "--theme-background-color": "#5f6368",
      "--theme-text-color": "#ffffff",
      "--theme-text-shadow": "0 1px 2px rgba(0, 0, 0, 0.35)",
      "--theme-icon-border-radius": "5px",
      "--theme-overlay-color": "rgba(255, 255, 255, 0.06)",
      "--theme-overlay-color-hover": "rgba(255, 255, 255, 0.12)",
      "--theme-dock-background-color": "rgba(34, 44, 63, 0.12)",
      "--theme-icon-folder-background-color": "#e91e63",
    },
  },
];
