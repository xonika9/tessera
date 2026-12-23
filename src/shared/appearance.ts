import type { TextTone } from "#app/shared/backdrop";
import { DARK_TEXT_HEX, LIGHT_TEXT_HEX } from "#app/shared/color";
import type { TesseraConfig } from "#app/shared/config";
import { ICON_SIZES } from "#app/shared/layout";
import { getTheme, type ThemeVar, WHITE_TEXT_SHADOW } from "#app/shared/themes";

/** Soft light halo that lifts dark text off busy wallpapers without a visible outline. */
const LIGHT_TEXT_SHADOW = "0 0 6px rgba(255, 255, 255, 0.7), 0 0 2px rgba(255, 255, 255, 0.5)";

/**
 * The text tone forced for this config, or `null` when the theme's own text color applies:
 * `light`/`dark` always; `auto` follows the measured brightness of an uploaded wallpaper or a
 * solid color (`backdropTone`, see `src/newtab/theme/backdrop-tone.ts`) and the theme's text
 * on the theme's own background.
 */
export function effectiveTextTone(
  config: TesseraConfig,
  backdropTone: TextTone | null = null,
): TextTone | null {
  const mode = config.theme.textColorMode;
  if (mode === "light" || mode === "dark") return mode;
  return config.theme.backgroundSource === "theme" ? null : backdropTone;
}

/**
 * `dark` when the text over the background is light (so scrollbars, form controls, menus,
 * dialogs, and search should be dark too), otherwise `light`.
 */
export function resolveColorScheme(
  config: TesseraConfig,
  backdropTone: TextTone | null = null,
): "light" | "dark" {
  const tone = effectiveTextTone(config, backdropTone);
  if (tone) return tone === "light" ? "dark" : "light";
  return getTheme(config.theme.id).kind === "light" ? "light" : "dark";
}

/**
 * Resolves the CSS variables for `:root` from the theme plus user overrides.
 * Text color comes from the theme, or is forced light/dark: by the user, or in `auto` mode
 * from the wallpaper's measured brightness (`backdropTone`).
 */
export function resolveRootVars(
  config: TesseraConfig,
  backdropTone: TextTone | null = null,
): Record<string, string> {
  const theme = getTheme(config.theme.id);
  const vars: Record<string, string> = { ...theme.vars };
  const tone = effectiveTextTone(config, backdropTone);
  if (tone === "light") {
    vars["--theme-text-color" satisfies ThemeVar] = LIGHT_TEXT_HEX;
    vars["--theme-text-shadow" satisfies ThemeVar] = WHITE_TEXT_SHADOW;
  } else if (tone === "dark") {
    vars["--theme-text-color" satisfies ThemeVar] = DARK_TEXT_HEX;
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
