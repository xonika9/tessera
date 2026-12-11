import { useEffect, useMemo } from "react";
import { useConfigStore } from "#app/newtab/state/config-store";
import { getPlatform } from "#app/platform/index";
import { createTranslator, type Locale, resolveLocale, type Translate } from "#app/shared/i18n";

export function useLocale(): Locale {
  const preference = useConfigStore((s) => s.config.language);
  return resolveLocale(preference, getPlatform().i18n.getUILanguage());
}

export function useT(): Translate {
  const locale = useLocale();
  return useMemo(() => createTranslator(locale), [locale]);
}

/** Keeps `<html lang>` in sync for screen readers and hyphenation. */
export function useDocumentLanguage() {
  const locale = useLocale();
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
}
