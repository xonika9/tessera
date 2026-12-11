import { useLayoutEffect } from "react";
import { useConfigStore } from "#app/newtab/state/config-store";
import { resolveRootVars } from "#app/shared/appearance";

/** Mirrors the resolved theme variables onto `:root`. */
export function useApplyTheme() {
  const config = useConfigStore((s) => s.config);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const vars = resolveRootVars(config);
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    root.dataset.theme = config.theme.id;
    return () => {
      for (const name of Object.keys(vars)) root.style.removeProperty(name);
    };
  }, [config]);
}
