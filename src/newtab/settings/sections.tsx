import { Check } from "lucide-react";
import { useRef, useState } from "react";
import { reloadWallpaper } from "#app/newtab/components/Background";
import { reloadAllCustomIcons } from "#app/newtab/favicon/custom-icons";
import { clearFaviconCache } from "#app/newtab/favicon/favicon-visual";
import { useT } from "#app/newtab/i18n";
import {
  Button,
  ColorField,
  Group,
  Hint,
  RadioGroup,
  Row,
  SectionTitle,
  Select,
  Slider,
  Toggle,
} from "#app/newtab/settings/controls";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { getPlatform } from "#app/platform/index";
import {
  BackupError,
  backupFileName,
  createBackup,
  readBackup,
  restoreBackup,
} from "#app/shared/backup";
import { BlendModeSchema, type TesseraConfig } from "#app/shared/config";
import { LANGUAGE_NAMES, type MessageKey, resolveLocale } from "#app/shared/i18n";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { BUILTIN_THEMES, type ThemeDefinition } from "#app/shared/themes";
import { listFolders } from "#app/shared/tree";

function useConfig() {
  const config = useConfigStore((s) => s.config);
  const patchConfig = useConfigStore((s) => s.patchConfig);
  /** Shallow-merges into one top-level section of the config. */
  const patch = <K extends keyof TesseraConfig>(key: K, value: Partial<TesseraConfig[K]>) =>
    void patchConfig((c) => ({ ...c, [key]: { ...(c[key] as object), ...value } }));
  return { config, patch, patchConfig };
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

export function LayoutSection() {
  const t = useT();
  const { config, patch } = useConfig();
  const px = (value: number) => t("settings.px", { value });
  return (
    <>
      <SectionTitle>{t("settings.nav.layout")}</SectionTitle>
      <Group>
        <Slider
          label={t("layout.maxColumns")}
          value={config.layout.maxColumns}
          min={3}
          max={16}
          testId="slider-maxColumns"
          onChange={(maxColumns) => patch("layout", { maxColumns })}
        />
        <Slider
          label={t("layout.columnGap")}
          value={config.layout.columnGap}
          min={0}
          max={120}
          format={px}
          testId="slider-columnGap"
          onChange={(columnGap) => patch("layout", { columnGap })}
        />
        <Slider
          label={t("layout.rowGap")}
          value={config.layout.rowGap}
          min={0}
          max={120}
          format={px}
          testId="slider-rowGap"
          onChange={(rowGap) => patch("layout", { rowGap })}
        />
        <Hint>{t("layout.hint")}</Hint>
      </Group>
    </>
  );
}

export function IconsSection() {
  const t = useT();
  const { config, patch } = useConfig();
  const [cleared, setCleared] = useState(false);
  const icons = config.icons;
  return (
    <>
      <SectionTitle>{t("settings.nav.icons")}</SectionTitle>
      <Group>
        <Row label={t("icons.size")}>
          <RadioGroup
            name="icon-size"
            inline
            value={icons.size}
            options={[
              { value: "small", label: t("icons.small") },
              { value: "medium", label: t("icons.medium") },
              { value: "large", label: t("icons.large") },
            ]}
            onChange={(size) => patch("icons", { size })}
          />
        </Row>
      </Group>
      <Group title={t("icons.folders")}>
        <Toggle
          label={t("icons.preview")}
          checked={icons.previewFolderContents}
          onChange={(previewFolderContents) => patch("icons", { previewFolderContents })}
        />
        <div className="settings-indent">
          <RadioGroup
            name="folder-grid"
            inline
            disabled={!icons.previewFolderContents}
            value={icons.folderGrid}
            options={[
              { value: "3x3", label: t("icons.grid3") },
              { value: "2x2", label: t("icons.grid2") },
            ]}
            onChange={(folderGrid) => patch("icons", { folderGrid })}
          />
          <ColorField
            label={t("icons.background")}
            value={icons.folderBackgroundColor}
            disabled={!icons.previewFolderContents}
            onChange={(folderBackgroundColor) => patch("icons", { folderBackgroundColor })}
          />
          <Slider
            label={t("icons.opacity")}
            value={icons.folderBackgroundOpacity}
            min={0}
            max={1}
            step={0.05}
            format={percent}
            disabled={!icons.previewFolderContents}
            onChange={(folderBackgroundOpacity) => patch("icons", { folderBackgroundOpacity })}
          />
        </div>
      </Group>
      <Group title={t("icons.favicons")}>
        <Toggle
          label={t("icons.fetchOnline")}
          checked={icons.fetchMissingOnline}
          onChange={(fetchMissingOnline) => patch("icons", { fetchMissingOnline })}
        />
        <Hint>{t("icons.fetchOnlineHint")}</Hint>
      </Group>
      <Group title={t("icons.cache")}>
        <Hint>{t("icons.cacheHint")}</Hint>
        <div className="settings-actions">
          <Button
            onClick={() => {
              void clearFaviconCache().then(() => setCleared(true));
            }}
          >
            {t("icons.clearCache")}
          </Button>
          {cleared && (
            <span className="settings-status" role="status">
              {t("icons.cacheCleared")}
            </span>
          )}
        </div>
      </Group>
    </>
  );
}

export function DockSection() {
  const t = useT();
  const { config, patch } = useConfig();
  const tree = useBookmarksStore((s) => s.tree);
  const dock = config.dock;
  const folders = listFolders(tree);
  return (
    <>
      <SectionTitle>{t("settings.nav.dock")}</SectionTitle>
      <Group>
        <Toggle
          label={t("dock.show")}
          checked={dock.enabled}
          onChange={(enabled) => patch("dock", { enabled })}
        />
        <Select
          label={t("dock.folder")}
          value={dock.folderId}
          disabled={!dock.enabled}
          options={folders.map((f) => ({
            value: f.id,
            label: `${" ".repeat(f.depth)}${f.title}`,
          }))}
          onChange={(folderId) => patch("dock", { folderId })}
        />
        <Toggle
          label={t("dock.doubleClick")}
          checked={dock.doubleClickOpensFolder}
          disabled={!dock.enabled}
          onChange={(doubleClickOpensFolder) => patch("dock", { doubleClickOpensFolder })}
        />
      </Group>
      <Group title={t("dock.background")}>
        <RadioGroup
          name="dock-background"
          inline
          value={dock.backgroundSource}
          options={[
            { value: "theme", label: t("dock.fromTheme") },
            { value: "color", label: t("dock.color") },
          ]}
          onChange={(backgroundSource) => patch("dock", { backgroundSource })}
        />
        <ColorField
          label={t("dock.color")}
          value={dock.backgroundColor}
          disabled={dock.backgroundSource !== "color"}
          onChange={(backgroundColor) => patch("dock", { backgroundColor })}
        />
        <Slider
          label={t("dock.opacity")}
          value={dock.backgroundOpacity}
          min={0}
          max={1}
          step={0.05}
          format={percent}
          disabled={dock.backgroundSource !== "color"}
          onChange={(backgroundOpacity) => patch("dock", { backgroundOpacity })}
        />
      </Group>
    </>
  );
}

function ThemeCard({
  theme,
  active,
  name,
  onSelect,
}: {
  theme: ThemeDefinition;
  active: boolean;
  name: string;
  onSelect: () => void;
}) {
  const v = theme.vars;
  return (
    <button
      type="button"
      className="theme-card"
      aria-pressed={active}
      data-theme-id={theme.id}
      onClick={onSelect}
    >
      <span
        className="theme-preview"
        style={{
          backgroundColor: v["--theme-background-color"],
          backgroundImage: v["--theme-background-image"],
          color: v["--theme-text-color"],
        }}
      >
        <span className="theme-preview-bar" style={{ background: v["--theme-overlay-color"] }} />
        <span className="theme-preview-tiles">
          {["#3b6fd4", "#e8710a"].map((color) => (
            <span
              key={color}
              className="theme-preview-tile"
              style={{ background: color, borderRadius: v["--theme-icon-border-radius"] }}
            >
              <span className="theme-preview-badge" />
            </span>
          ))}
          <span
            className="theme-preview-tile theme-preview-folder"
            style={{ borderRadius: v["--theme-icon-border-radius"] }}
          >
            {["#3b6fd4", "#2f855a", v["--theme-icon-folder-background-color"], "#b7472a"].map(
              (color, i) => (
                <span key={i} style={{ background: color }} />
              ),
            )}
          </span>
        </span>
        <span
          className="theme-preview-dock"
          style={{ background: v["--theme-dock-background-color"] }}
        />
        {active && (
          <span className="theme-check">
            <Check aria-hidden />
          </span>
        )}
      </span>
      <span className="theme-name">{name}</span>
    </button>
  );
}

export function ThemeSection() {
  const t = useT();
  const { config, patch } = useConfig();
  return (
    <>
      <SectionTitle>{t("theme.gallery")}</SectionTitle>
      <div className="settings-actions settings-actions--top">
        <Button onClick={() => patch("theme", { backgroundSource: "theme", filterActive: false })}>
          {t("theme.reset")}
        </Button>
        <Hint>{t("theme.resetHint")}</Hint>
      </div>
      <div className="theme-gallery">
        {BUILTIN_THEMES.map((theme) => (
          <ThemeCard
            key={theme.id}
            theme={theme}
            active={config.theme.id === theme.id}
            name={t(`theme.name.${theme.id}` as MessageKey)}
            onSelect={() => patch("theme", { id: theme.id })}
          />
        ))}
      </div>
    </>
  );
}

const MAX_WALLPAPER_BYTES = 20 * 1024 * 1024;

export function BackgroundSection() {
  const t = useT();
  const { config, patch } = useConfig();
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const theme = config.theme;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > MAX_WALLPAPER_BYTES) {
      setError(t("background.fileError"));
      return;
    }
    setError(null);
    await getKeyValueStore().set(KV_KEYS.wallpaper, file);
    patch("theme", { backgroundSource: "file", backgroundFileName: file.name });
    reloadWallpaper();
  };

  return (
    <>
      <SectionTitle>{t("settings.nav.background")}</SectionTitle>
      <Group>
        <RadioGroup
          name="background-source"
          value={theme.backgroundSource}
          options={[
            { value: "theme", label: t("background.fromTheme") },
            {
              value: "file",
              label: t("background.fromFile"),
              extra: (
                <div className="settings-actions">
                  <Button onClick={() => fileRef.current?.click()}>
                    {t("background.chooseFile")}
                  </Button>
                  <span className="settings-file" data-testid="wallpaper-name">
                    {theme.backgroundFileName ?? t("background.noFile")}
                  </span>
                </div>
              ),
            },
            {
              value: "color",
              label: t("background.color"),
              extra: (
                <input
                  className="settings-color"
                  type="color"
                  aria-label={t("background.color")}
                  value={theme.backgroundColor}
                  onChange={(e) =>
                    patch("theme", { backgroundSource: "color", backgroundColor: e.target.value })
                  }
                />
              ),
            },
          ]}
          onChange={(backgroundSource) => patch("theme", { backgroundSource })}
        />
        {error && <span className="dialog-error">{error}</span>}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          data-testid="wallpaper-input"
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </Group>
      <Group title={t("background.filter")}>
        <Toggle
          label={t("background.filterActive")}
          checked={theme.filterActive}
          onChange={(filterActive) => patch("theme", { filterActive })}
        />
        <ColorField
          label={t("background.filterColor")}
          value={theme.filterColor}
          disabled={!theme.filterActive}
          onChange={(filterColor) => patch("theme", { filterColor })}
        />
        <Slider
          label={t("background.filterOpacity")}
          value={theme.filterOpacity}
          min={0}
          max={1}
          step={0.05}
          format={percent}
          disabled={!theme.filterActive}
          onChange={(filterOpacity) => patch("theme", { filterOpacity })}
        />
        <Select
          label={t("background.blendMode")}
          value={theme.filterBlendMode}
          disabled={!theme.filterActive}
          options={BlendModeSchema.options.map((mode) => ({
            value: mode,
            label: t(`blend.${mode}` as MessageKey),
          }))}
          onChange={(filterBlendMode) => patch("theme", { filterBlendMode })}
        />
      </Group>
    </>
  );
}

export function SearchSection() {
  const t = useT();
  const { config, patch } = useConfig();
  return (
    <>
      <SectionTitle>{t("settings.nav.search")}</SectionTitle>
      <Group>
        <Toggle
          label={t("searchSettings.enabled")}
          checked={config.search.enabled}
          onChange={(enabled) => patch("search", { enabled })}
        />
        <Toggle
          label={t("searchSettings.openInNewTab")}
          checked={config.search.openInNewTab}
          disabled={!config.search.enabled}
          onChange={(openInNewTab) => patch("search", { openInNewTab })}
        />
      </Group>
    </>
  );
}

export function LanguageSection() {
  const t = useT();
  const { config, patchConfig } = useConfig();
  const detected = resolveLocale("auto", getPlatform().i18n.getUILanguage());
  return (
    <>
      <SectionTitle>{t("settings.nav.language")}</SectionTitle>
      <Group title={t("language.label")}>
        <RadioGroup
          name="language"
          value={config.language}
          options={[
            { value: "auto", label: t("language.auto", { language: LANGUAGE_NAMES[detected] }) },
            { value: "en", label: LANGUAGE_NAMES.en },
            { value: "ru", label: LANGUAGE_NAMES.ru },
          ]}
          onChange={(language) => void patchConfig((c) => ({ ...c, language }))}
        />
      </Group>
    </>
  );
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BackupSection() {
  const t = useT();
  const { config } = useConfig();
  const updateConfig = useConfigStore((s) => s.updateConfig);
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const backup = async () => {
    const payload = await createBackup(config, getKeyValueStore());
    download(backupFileName(), JSON.stringify(payload, null, 2));
    setStatus({ ok: true, text: t("backup.saved") });
  };

  const restore = async (file: File | undefined) => {
    if (!file) return;
    try {
      const payload = readBackup(await file.text());
      const next = await restoreBackup(payload, getKeyValueStore());
      await updateConfig(next);
      reloadWallpaper();
      reloadAllCustomIcons();
      setStatus({ ok: true, text: t("backup.restored") });
    } catch (error) {
      if (!(error instanceof BackupError)) throw error;
      setStatus({
        ok: false,
        text:
          error.kind === "json"
            ? t("backup.errorJson")
            : t("backup.errorFormat", { detail: error.detail }),
      });
    }
  };

  return (
    <>
      <SectionTitle>{t("settings.nav.backup")}</SectionTitle>
      <Group title={t("backup.backup")}>
        <Hint>{t("backup.backupHint")}</Hint>
        <div className="settings-actions">
          <Button primary onClick={() => void backup()}>
            {t("backup.backup")}
          </Button>
        </div>
      </Group>
      <Group title={t("backup.restore")}>
        <Hint>{t("backup.restoreHint")}</Hint>
        <div className="settings-actions">
          <Button onClick={() => fileRef.current?.click()}>{t("backup.restore")}</Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            data-testid="restore-input"
            onChange={(e) => {
              void restore(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </Group>
      {status && (
        <p
          className={`settings-status${status.ok ? "" : " settings-status--error"}`}
          role={status.ok ? "status" : "alert"}
          data-testid="backup-status"
        >
          {status.text}
        </p>
      )}
    </>
  );
}
