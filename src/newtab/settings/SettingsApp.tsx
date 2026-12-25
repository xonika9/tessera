import {
  Archive,
  Image,
  Languages,
  LayoutGrid,
  type LucideIcon,
  Palette,
  PanelBottom,
  Search,
  Shapes,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "#app/components/ui/button";
import { LoadError } from "#app/newtab/components/LoadError";
import { useDocumentLanguage, useT } from "#app/newtab/i18n";
import { BackupSection } from "#app/newtab/settings/BackupSection";
import {
  BackgroundSection,
  DockSection,
  IconsSection,
  LanguageSection,
  LayoutSection,
  SearchSection,
  ThemeSection,
} from "#app/newtab/settings/sections";
import {
  retryBookmarksSync,
  startBookmarksSync,
  useBookmarksStore,
} from "#app/newtab/state/bookmarks-store";
import { retryConfigSync, startConfigSync, useConfigStore } from "#app/newtab/state/config-store";
import { onBroadcast } from "#app/shared/broadcast";
import type { MessageKey } from "#app/shared/i18n";
import { SETTINGS_SECTIONS, type SettingsSection } from "#app/shared/settings-sections";

const NAV: { group: MessageKey; items: SettingsSection[] }[] = [
  { group: "settings.group.favorites", items: ["layout", "icons", "dock"] },
  { group: "settings.group.appearance", items: ["theme", "background"] },
  { group: "settings.group.general", items: ["search", "language", "backup"] },
];

const NAV_ICONS: Record<SettingsSection, LucideIcon> = {
  layout: LayoutGrid,
  icons: Shapes,
  dock: PanelBottom,
  theme: Palette,
  background: Image,
  search: Search,
  language: Languages,
  backup: Archive,
};

const SECTIONS: Record<SettingsSection, () => React.JSX.Element> = {
  layout: LayoutSection,
  icons: IconsSection,
  dock: DockSection,
  theme: ThemeSection,
  background: BackgroundSection,
  search: SearchSection,
  language: LanguageSection,
  backup: BackupSection,
};

const parseSection = (value: string): SettingsSection | undefined =>
  SETTINGS_SECTIONS.find((name) => name === value);

/** Section named by the URL hash (`settings.html#backup`), defaulting to Layout. */
const sectionFromHash = () => parseSection(window.location.hash.slice(1)) ?? "layout";

/**
 * Is a select, menu, or other popup open? Escape then belongs to it, not to the window.
 * (Closed popups can stay mounted, so check the expanded trigger instead.)
 */
const hasOpenPopup = () => document.querySelector('[aria-expanded="true"]') !== null;

/**
 * The settings page, opened in its own small browser window (`settings.html`) so it
 * never covers the New Tab grid. Changes reach open New Tab pages through storage
 * (config) and `broadcast` (wallpaper, custom icons, favicon cache).
 */
export function SettingsApp() {
  const t = useT();
  // Backup reads the bookmark tree (icons are saved and matched by URL): wait for both.
  const configLoaded = useConfigStore((s) => s.loaded);
  const configError = useConfigStore((s) => s.error);
  const saveError = useConfigStore((s) => s.saveError);
  const bookmarksLoaded = useBookmarksStore((s) => s.loaded);
  const bookmarksError = useBookmarksStore((s) => s.error);
  const loaded = configLoaded && bookmarksLoaded;
  const failed = !loaded && (configError || bookmarksError);
  const [section, setSectionState] = useState<SettingsSection>(sectionFromHash);
  useDocumentLanguage();

  useEffect(() => {
    const stopConfig = startConfigSync();
    const stopBookmarks = startBookmarksSync();
    return () => {
      stopConfig();
      stopBookmarks();
    };
  }, []);

  useEffect(() => {
    document.title = `Tessera — ${t("settings.title")}`;
  }, [t]);

  const setSection = useCallback((next: SettingsSection) => {
    setSectionState(next);
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${next}`);
  }, []);

  useEffect(() => {
    const onHash = () => setSectionState(sectionFromHash());
    const stopBroadcast = onBroadcast((message) => {
      if (message.type !== "settings-section") return;
      const next = parseSection(message.section);
      if (next) setSection(next);
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !hasOpenPopup()) window.close();
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();
    window.addEventListener("hashchange", onHash);
    // Capture phase: runs before an open popup handles (and closes on) the same Escape.
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu);
      stopBroadcast();
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [setSection]);

  const Section = SECTIONS[section];
  const retry = () => {
    if (useConfigStore.getState().error) retryConfigSync();
    if (useBookmarksStore.getState().error) retryBookmarksSync();
  };

  return (
    <div className="flex h-full text-sm" data-testid="settings">
      <nav
        className="flex w-52 shrink-0 flex-col gap-4 overflow-y-auto border-r bg-muted/40 p-3"
        aria-label={t("settings.title")}
      >
        <h1 className="settings-title px-2 pt-2 font-heading font-semibold text-base">
          {t("settings.title")}
        </h1>
        {NAV.map(({ group, items }) => (
          <div key={group} className="flex flex-col gap-0.5">
            <div className="px-2 pb-1 font-medium text-muted-foreground text-xs">{t(group)}</div>
            {items.map((item) => {
              const Icon = NAV_ICONS[item];
              return (
                <Button
                  key={item}
                  type="button"
                  variant="ghost"
                  className="justify-start font-normal aria-[current=page]:bg-background aria-[current=page]:font-medium aria-[current=page]:shadow-xs"
                  aria-current={item === section ? "page" : undefined}
                  data-section={item}
                  onClick={() => setSection(item)}
                >
                  <Icon data-icon="inline-start" aria-hidden />
                  {t(`settings.nav.${item}`)}
                </Button>
              );
            })}
          </div>
        ))}
      </nav>
      <main
        className="flex min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-8 pt-5 pb-7"
        data-testid={`settings-${section}`}
      >
        {saveError && (
          <p
            className="shrink-0 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive text-sm"
            role="alert"
            data-testid="settings-save-error"
          >
            {t("settings.saveError")}
          </p>
        )}
        {loaded && <Section />}
        {failed && <LoadError onRetry={retry} className="flex-1" />}
      </main>
    </div>
  );
}
