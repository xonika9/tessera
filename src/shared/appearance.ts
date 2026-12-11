import { readableTextColor } from "#app/shared/color";
import type { TesseraConfig } from "#app/shared/config";
import { ICON_SIZES } from "#app/shared/layout";
import { getTheme, type ThemeVar } from "#app/shared/themes";

/**
 * Resolves the CSS variables for `:root` from the theme plus user overrides.
 * Pure so it can be unit-tested and reused by the Stage 3 settings preview.
 */
export function resolveRootVars(config: TesseraConfig): Record<string, string> {
  const theme = getTheme(config.theme.id);
  const vars: Record<string, string> = { ...theme.vars };
  if (config.theme.backgroundSource === "color") {
    const textColor = readableTextColor(config.theme.backgroundColor);
    vars["--theme-text-color" satisfies ThemeVar] = textColor;
    vars["--theme-text-shadow" satisfies ThemeVar] =
      textColor === "#ffffff" ? "0 1px 2px rgba(0, 0, 0, 0.35)" : "none";
  }
  vars["--bookmark-icon-size"] = `${ICON_SIZES[config.icons.size]}px`;
  return vars;
}
