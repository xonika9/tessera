/** Sections of the settings window, in navigation order. */
export const SETTINGS_SECTIONS = [
  "layout",
  "icons",
  "dock",
  "theme",
  "background",
  "search",
  "language",
  "backup",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];
