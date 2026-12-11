import { blendColors, readableTextColor } from "#app/shared/color";
import type { TesseraConfig } from "#app/shared/config";
import { ICON_SIZES } from "#app/shared/layout";
import { getTheme, type ThemeVar } from "#app/shared/themes";

const DARK_TEXT_SHADOW = "0 1px 2px rgba(0, 0, 0, 0.45), 0 0 8px rgba(0, 0, 0, 0.28)";
/** Soft light halo that lifts dark text off busy, light wallpapers without a visible outline. */
const LIGHT_TEXT_SHADOW = "0 0 6px rgba(255, 255, 255, 0.7), 0 0 2px rgba(255, 255, 255, 0.5)";

export interface AppearanceContext {
  /** Average color of the uploaded wallpaper, once it has been analyzed. */
  wallpaperColor?: string | null;
}

/**
 * Resolves the CSS variables for `:root` from the theme plus user overrides.
 * Pure so it can be unit-tested and reused by the Stage 3 settings preview.
 * Solid-color and uploaded backgrounds switch text between white and dark to
 * whichever reads better on the (filtered) background.
 */
export function resolveRootVars(
  config: TesseraConfig,
  context: AppearanceContext = {},
): Record<string, string> {
  const theme = getTheme(config.theme.id);
  const vars: Record<string, string> = { ...theme.vars };
  let background: string | null = null;
  if (config.theme.backgroundSource === "color") background = config.theme.backgroundColor;
  else if (config.theme.backgroundSource === "file") background = context.wallpaperColor ?? null;
  if (background) {
    const { filterActive, filterColor, filterOpacity, filterBlendMode } = config.theme;
    const seen = filterActive
      ? blendColors(background, filterColor, filterBlendMode, filterOpacity)
      : background;
    const textColor = readableTextColor(seen);
    vars["--theme-text-color" satisfies ThemeVar] = textColor;
    vars["--theme-text-shadow" satisfies ThemeVar] =
      textColor === "#ffffff"
        ? DARK_TEXT_SHADOW
        : config.theme.backgroundSource === "file"
          ? LIGHT_TEXT_SHADOW
          : "none";
  }
  vars["--bookmark-icon-size"] = `${ICON_SIZES[config.icons.size]}px`;
  return vars;
}
