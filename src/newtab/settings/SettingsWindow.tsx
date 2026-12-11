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
  X,
} from "lucide-react";
import { Button } from "#app/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "#app/components/ui/dialog";
import { useT } from "#app/newtab/i18n";
import { claimEscape } from "#app/newtab/interaction";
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

export function SettingsWindow() {
  const settings = useUiStore((s) => s.settings);
  if (!settings.open) return null;
  return <SettingsPanel section={settings.section} />;
}

function SettingsPanel({ section }: { section: SettingsSection }) {
  const t = useT();
  const closeSettings = useUiStore((s) => s.closeSettings);
  const setSection = useUiStore((s) => s.setSettingsSection);
  const Section = SECTIONS[section];

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        claimEscape(details);
        closeSettings();
      }}
    >
      <DialogContent
        showCloseButton={false}
        data-testid="settings"
        className="flex h-[min(640px,calc(100vh-48px))] max-w-[calc(100%-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[880px]"
        onContextMenu={(event) => event.preventDefault()}
      >
        <DialogTitle className="sr-only">{t("settings.title")}</DialogTitle>
        <nav
          className="flex w-52 shrink-0 flex-col gap-4 overflow-y-auto border-r bg-muted/40 p-3"
          aria-label={t("settings.title")}
        >
          <div className="settings-title px-2 pt-2 font-heading font-semibold text-base">
            {t("settings.title")}
          </div>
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
                    {t(`settings.nav.${item}` as MessageKey)}
                  </Button>
                );
              })}
            </div>
          ))}
        </nav>
        <div
          className="relative flex min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-8 py-7"
          data-testid={`settings-${section}`}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="absolute top-3 right-3"
            aria-label={t("settings.close")}
            title={t("settings.close")}
            onClick={closeSettings}
          >
            <X aria-hidden />
          </Button>
          <Section />
        </div>
      </DialogContent>
    </Dialog>
  );
}
