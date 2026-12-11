import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useT } from "#app/newtab/i18n";
import {
  BackgroundSection,
  BackupSection,
  DockSection,
  IconsSection,
  LanguageSection,
  LayoutSection,
  SearchSection,
  ThemeSection,
} from "#app/newtab/settings/sections";
import { type SettingsSection, useUiStore } from "#app/newtab/state/ui-store";
import type { MessageKey } from "#app/shared/i18n";

const NAV: { group: MessageKey; items: SettingsSection[] }[] = [
  { group: "settings.group.favorites", items: ["layout", "icons", "dock"] },
  { group: "settings.group.appearance", items: ["theme", "background"] },
  { group: "settings.group.general", items: ["search", "language", "backup"] },
];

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

export function SettingsWindow() {
  const settings = useUiStore((s) => s.settings);
  if (!settings.open) return null;
  return <SettingsPanel section={settings.section} />;
}

function SettingsPanel({ section }: { section: SettingsSection }) {
  const t = useT();
  const closeSettings = useUiStore((s) => s.closeSettings);
  const setSection = useUiStore((s) => s.setSettingsSection);
  const ref = useRef<HTMLDivElement>(null);
  const Section = SECTIONS[section];

  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click closes the window; Escape works from inside it.
    <div
      className="settings-backdrop"
      data-testid="settings"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) closeSettings();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={ref}
        className="settings-window"
        role="dialog"
        aria-modal="true"
        aria-label={t("settings.title")}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closeSettings();
          }
        }}
      >
        <nav className="settings-sidebar" aria-label={t("settings.title")}>
          <div className="settings-sidebar-title">{t("settings.title")}</div>
          {NAV.map(({ group, items }) => (
            <div key={group} className="settings-nav-group">
              <div className="settings-nav-label">{t(group)}</div>
              {items.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="settings-nav-item"
                  aria-current={item === section ? "page" : undefined}
                  data-section={item}
                  onClick={() => setSection(item)}
                >
                  {t(`settings.nav.${item}` as MessageKey)}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="settings-pane" data-testid={`settings-${section}`}>
          <button
            type="button"
            className="settings-close"
            aria-label={t("settings.close")}
            title={t("settings.close")}
            onClick={closeSettings}
          >
            <X aria-hidden />
          </button>
          <Section />
        </div>
      </div>
    </div>
  );
}
