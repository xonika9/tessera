import type { TesseraConfig } from "#app/shared/config";
import { ICON_SIZES } from "#app/shared/layout";
import { getTheme, type ThemeVar } from "#app/shared/themes";

export const LIGHT_TEXT = "#ffffff";
export const DARK_TEXT = "#202124";
const DARK_TEXT_SHADOW = "0 1px 2px rgba(0, 0, 0, 0.45), 0 0 8px rgba(0, 0, 0, 0.28)";
/** Soft light halo that lifts dark text off busy wallpapers without a visible outline. */
const LIGHT_TEXT_SHADOW = "0 0 6px rgba(255, 255, 255, 0.7), 0 0 2px rgba(255, 255, 255, 0.5)";

/**
 * Resolves the CSS variables for `:root` from the theme plus user overrides.
 * Text color never follows the background's brightness: it comes from the theme
 * (`textColorMode: "theme"`) or is forced light/dark by the user.
 */
export function resolveRootVars(config: TesseraConfig): Record<string, string> {
  const theme = getTheme(config.theme.id);
  const vars: Record<string, string> = { ...theme.vars };
  const mode = config.theme.textColorMode;
  if (mode === "light") {
    vars["--theme-text-color" satisfies ThemeVar] = LIGHT_TEXT;
    vars["--theme-text-shadow" satisfies ThemeVar] = DARK_TEXT_SHADOW;
  } else if (mode === "dark") {
    vars["--theme-text-color" satisfies ThemeVar] = DARK_TEXT;
    vars["--theme-text-shadow" satisfies ThemeVar] =
      config.theme.backgroundSource === "theme" ? "none" : LIGHT_TEXT_SHADOW;
  }
  vars["--bookmark-icon-size"] = `${ICON_SIZES[config.icons.size]}px`;
  Object.assign(vars, shapeVars(config.icons));
  return vars;
}

const FOLDER_GLYPH_RADIUS: Record<TesseraConfig["icons"]["folderGlyphShape"], string> = {
  circle: "50%",
  rounded: "28%",
  square: "8%",
};

/**
 * User overrides of the theme's tile shape. Radii are percentages so they scale with
 * the icon size; folder previews of circle tiles stay rounded squares (a 3×3 grid
 * would be clipped by a circle), like the built-in circle themes.
 */
function shapeVars(icons: TesseraConfig["icons"]): Record<string, string> {
  const vars: Record<string, string> = {
    "--folder-glyph-radius": FOLDER_GLYPH_RADIUS[icons.folderGlyphShape],
  };
  if (icons.tileShape === "theme") return vars;
  const radius = { square: "0%", rounded: `${icons.tileRadius}%`, circle: "50%" }[icons.tileShape];
  vars["--theme-icon-border-radius" satisfies ThemeVar] = radius;
  vars["--theme-folder-border-radius" satisfies ThemeVar] =
    icons.tileShape === "circle" ? "28%" : radius;
  return vars;
}
