import { useLayoutEffect } from "react";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useBackdropTone } from "#app/newtab/theme/backdrop-tone";
import { resolveColorScheme, resolveRootVars } from "#app/shared/appearance";

/**
 * Mirrors the resolved theme variables onto `:root`, and the color scheme: `.dark` switches the
 * shadcn tokens (menus, dialogs, search, toasts) and `color-scheme` the scrollbars and form
 * controls, so they follow the text over the background (light text → dark surfaces).
 */
export function useApplyTheme() {
  const config = useConfigStore((s) => s.config);
  const backdropTone = useBackdropTone();

  useLayoutEffect(() => {
    const root = document.documentElement;
    const vars = resolveRootVars(config, backdropTone);
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    const scheme = resolveColorScheme(config, backdropTone);
    root.classList.toggle("dark", scheme === "dark");
    root.style.colorScheme = scheme;
    root.dataset.theme = config.theme.id;
    return () => {
      for (const name of Object.keys(vars)) root.style.removeProperty(name);
    };
  }, [config, backdropTone]);
}
