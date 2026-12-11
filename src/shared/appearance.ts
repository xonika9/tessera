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
  return vars;
}
