import { Check } from "lucide-react";
import { useRef, useState } from "react";
import { decode } from "#app/newtab/favicon/custom-icons";
import { clearFaviconCache } from "#app/newtab/favicon/favicon-visual";
import { useT } from "#app/newtab/i18n";
import {
  Button,
  ColorField,
  Group,
  Hint,
  Row,
  SectionTitle,
  Segmented,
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
  restoreBackupWithRollback,
} from "#app/shared/backup";
import { broadcast } from "#app/shared/broadcast";
import { BlendModeSchema, TEXT_COLOR_MODES, type TesseraConfig } from "#app/shared/config";
import { LANGUAGE_NAMES, type MessageKey, resolveLocale } from "#app/shared/i18n";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { BUILTIN_THEMES, getTheme, type ThemeDefinition } from "#app/shared/themes";
import { listFolders } from "#app/shared/tree";

function useConfig() {
  const config = useConfigStore((s) => s.config);
  const patchConfig = useConfigStore((s) => s.patchConfig);
  // The store reports failures in `saveError`; this handler only avoids unhandled rejections.
  const save = (recipe: (config: TesseraConfig) => TesseraConfig) =>
    void patchConfig(recipe).catch(() => undefined);
  /** Shallow-merges into one top-level section of the config. */
  const patch = <K extends keyof TesseraConfig>(key: K, value: Partial<TesseraConfig[K]>) =>
    save((c) => ({ ...c, [key]: { ...(c[key] as object), ...value } }));
  return { config, patch, save };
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
          <Segmented
            label={t("icons.size")}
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
        <div className="flex flex-col gap-3 pl-12">
          <Segmented
            label={t("icons.folders")}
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
      <Group title={t("icons.look")}>
        <Row label={t("icons.tileStyle")}>
          <Segmented
            label={t("icons.tileStyle")}
            testId="tile-style"
            value={icons.tileStyle}
            options={[
              { value: "adaptive", label: t("icons.styleAdaptive") },
              { value: "plain", label: t("icons.stylePlain") },
            ]}
            onChange={(tileStyle) => patch("icons", { tileStyle })}
          />
        </Row>
        <Row label={t("icons.miniStyle")}>
          <Segmented
            label={t("icons.miniStyle")}
            testId="mini-style"
            value={icons.miniStyle}
            options={[
              { value: "adaptive", label: t("icons.styleAdaptive") },
              { value: "plain", label: t("icons.stylePlain") },
              { value: "full", label: t("icons.styleFull") },
            ]}
            onChange={(miniStyle) => patch("icons", { miniStyle })}
          />
        </Row>
        <Hint>{t("icons.styleHint")}</Hint>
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
        <div className="flex items-center gap-3">
          <Button
            onClick={() => {
              void clearFaviconCache().then(() => {
                broadcast({ type: "favicon-cache-cleared" });
                setCleared(true);
              });
            }}
          >
            {t("icons.clearCache")}
          </Button>
          {cleared && (
            <span className="text-muted-foreground text-sm" role="status">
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
  const folders = listFolders(tree, t("folder.untitled"));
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
          testId="dock-folder"
          options={folders.map((f) => ({ value: f.id, label: f.title, depth: f.depth }))}
          onChange={(folderId) => patch("dock", { folderId })}
        />
        <Row label={t("dock.align")}>
          <Segmented
            label={t("dock.align")}
            value={dock.align}
            disabled={!dock.enabled}
            options={[
              { value: "center", label: t("dock.alignCenter") },
              { value: "left", label: t("dock.alignLeft") },
            ]}
            onChange={(align) => patch("dock", { align })}
          />
        </Row>
        <Toggle
          label={t("dock.doubleClick")}
          checked={dock.doubleClickOpensFolder}
          disabled={!dock.enabled}
          onChange={(doubleClickOpensFolder) => patch("dock", { doubleClickOpensFolder })}
        />
      </Group>
      <Group title={t("dock.background")}>
        <Segmented
          label={t("dock.background")}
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

/** Miniature of the theme: top bar, two bookmark tiles, a folder preview, and the dock. */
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
      className="theme-card group flex flex-col gap-1.5 rounded-lg text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      aria-pressed={active}
      data-theme-id={theme.id}
      onClick={onSelect}
    >
      <span
        className="relative flex h-20 flex-col overflow-hidden rounded-lg bg-cover ring-1 ring-foreground/10 transition-shadow group-hover:ring-foreground/25 group-aria-pressed:ring-2 group-aria-pressed:ring-primary group-aria-pressed:ring-offset-2 group-aria-pressed:ring-offset-background"
        style={{
          backgroundColor: v["--theme-background-color"],
          backgroundImage: v["--theme-background-image"],
          color: v["--theme-text-color"],
        }}
      >
        <span
          className="h-2.5 shrink-0"
          style={{
            background: v["--theme-overlay-color"],
            boxShadow: v["--theme-topbar-box-shadow"],
          }}
        />
        <span className="flex flex-1 items-center justify-center gap-2.5">
          {["#3b6fd4", "#e8710a"].map((color) => (
            <span
              key={color}
              className="flex size-6 items-center justify-center"
              style={{
                background: color,
                borderRadius: v["--theme-icon-border-radius"],
                filter: v["--theme-icon-filter"],
              }}
            >
              <span className="size-2.5 rounded-full bg-white/60" />
            </span>
          ))}
          <span
            className="grid size-6 grid-cols-2 gap-0.5 bg-white/85 p-1"
            style={{
              borderRadius: v["--theme-folder-border-radius"],
              boxShadow: v["--theme-folder-box-shadow"],
            }}
          >
            {["#3b6fd4", "#2f855a", v["--theme-icon-folder-background-color"], "#b7472a"].map(
              (color, i) => (
                <span
                  key={i}
                  className="aspect-square rounded-[2px]"
                  style={{ background: color }}
                />
              ),
            )}
          </span>
        </span>
        <span
          className="h-3 shrink-0"
          style={{
            background: v["--theme-dock-background-color"],
            boxShadow: v["--theme-dock-box-shadow"],
          }}
        />
        {active && (
          <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Check className="size-3.5" aria-hidden />
          </span>
        )}
      </span>
      <span className="px-0.5 text-muted-foreground text-xs group-aria-pressed:font-medium group-aria-pressed:text-foreground">
        {name}
      </span>
    </button>
  );
}

export function ThemeSection() {
  const t = useT();
  const { config, patch } = useConfig();
  return (
    <>
      <SectionTitle>{t("theme.gallery")}</SectionTitle>
      <div className="flex items-center gap-3">
        <Button onClick={() => patch("theme", { backgroundSource: "theme", filterActive: false })}>
          {t("theme.reset")}
        </Button>
        <Hint>{t("theme.resetHint")}</Hint>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-x-3.5 gap-y-4 p-1">
        {BUILTIN_THEMES.map((theme) => (
          <ThemeCard
            key={theme.id}
            theme={theme}
            active={getTheme(config.theme.id).id === theme.id}
            name={t(`theme.name.${theme.id}` as MessageKey)}
            onSelect={() => patch("theme", { id: theme.id })}
          />
        ))}
      </div>
      <Group title={t("shape.title")}>
        <Row label={t("shape.tiles")}>
          <Segmented
            label={t("shape.tiles")}
            testId="tile-shape"
            value={config.icons.tileShape}
            options={[
              { value: "theme", label: t("shape.fromTheme") },
              { value: "square", label: t("shape.square") },
              { value: "rounded", label: t("shape.rounded") },
              { value: "circle", label: t("shape.circle") },
            ]}
            onChange={(tileShape) => patch("icons", { tileShape })}
          />
        </Row>
        <Slider
          label={t("shape.radius")}
          testId="slider-tileRadius"
          value={config.icons.tileRadius}
          min={0}
          max={40}
          step={1}
          format={(value) => `${value}%`}
          disabled={config.icons.tileShape !== "rounded"}
          onChange={(tileRadius) => patch("icons", { tileRadius })}
        />
        <Row label={t("shape.folderGlyph")}>
          <Segmented
            label={t("shape.folderGlyph")}
            testId="folder-glyph-shape"
            value={config.icons.folderGlyphShape}
            options={[
              { value: "circle", label: t("shape.circle") },
              { value: "rounded", label: t("shape.rounded") },
              { value: "square", label: t("shape.square") },
            ]}
            onChange={(folderGlyphShape) => patch("icons", { folderGlyphShape })}
          />
        </Row>
        <Hint>{t("shape.hint")}</Hint>
      </Group>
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
    try {
      await decode(file);
    } catch {
      setError(t("background.readError"));
      return;
    }
    try {
      await getKeyValueStore().set(KV_KEYS.wallpaper, file);
    } catch {
      setError(t("background.saveError"));
      return;
    }
    patch("theme", { backgroundSource: "file", backgroundFileName: file.name });
    broadcast({ type: "wallpaper-changed" });
  };

  return (
    <>
      <SectionTitle>{t("settings.nav.background")}</SectionTitle>
      <Group>
        <Row label={t("background.source")}>
          <Segmented
            label={t("background.source")}
            testId="background-source"
            value={theme.backgroundSource}
            options={[
              { value: "theme", label: t("background.fromTheme") },
              { value: "file", label: t("background.fromFile") },
              { value: "color", label: t("background.color") },
            ]}
            onChange={(backgroundSource) => patch("theme", { backgroundSource })}
          />
        </Row>
        <Row label={t("background.image")}>
          <Button onClick={() => fileRef.current?.click()}>{t("background.chooseFile")}</Button>
          <span className="truncate text-muted-foreground text-sm" data-testid="wallpaper-name">
            {theme.backgroundFileName ?? t("background.noFile")}
          </span>
        </Row>
        <ColorField
          label={t("background.color")}
          value={theme.backgroundColor}
          onChange={(backgroundColor) =>
            patch("theme", { backgroundSource: "color", backgroundColor })
          }
        />
        {error && (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        )}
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
      <Group title={t("background.text")}>
        <Row label={t("background.textColor")}>
          <Segmented
            label={t("background.textColor")}
            testId="text-color-mode"
            value={theme.textColorMode}
            options={TEXT_COLOR_MODES.map((mode) => ({
              value: mode,
              label: t(`background.text.${mode}`),
            }))}
            onChange={(textColorMode) => patch("theme", { textColorMode })}
          />
        </Row>
        <Hint>{t("background.textHint")}</Hint>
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
            label: t(`blend.${mode}`),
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
  const { config, save } = useConfig();
  const detected = resolveLocale("auto", getPlatform().i18n.getUILanguage());
  return (
    <>
      <SectionTitle>{t("settings.nav.language")}</SectionTitle>
      <Group title={t("language.label")}>
        <Segmented
          label={t("language.label")}
          value={config.language}
          options={[
            { value: "auto", label: t("language.auto", { language: LANGUAGE_NAMES[detected] }) },
            { value: "en", label: LANGUAGE_NAMES.en },
            { value: "ru", label: LANGUAGE_NAMES.ru },
          ]}
          onChange={(language) => save((c) => ({ ...c, language }))}
        />
      </Group>
    </>
  );
}

/** Decodes an image through a temporary object URL so unreadable bytes fail before restore. */
async function validateImage(blob: Blob): Promise<void> {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("image could not be decoded"));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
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
  const tree = useBookmarksStore((s) => s.tree);
  const fileRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const exclusive = async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const backup = () =>
    exclusive(async () => {
      try {
        const payload = await createBackup(config, getKeyValueStore(), tree);
        download(backupFileName(), JSON.stringify(payload, null, 2));
        setStatus({ ok: true, text: t("backup.saved") });
      } catch (error) {
        setStatus({
          ok: false,
          text: t("backup.errorExport", {
            detail: error instanceof Error ? error.message : String(error),
          }),
        });
      }
    });

  const restore = (file: File | undefined) => {
    if (!file) return;
    const errorDetail = (error: unknown) =>
      error instanceof Error ? error.message : String(error);
    return exclusive(async () => {
      try {
        const payload = readBackup(await file.text());
        const restored = await restoreBackupWithRollback(
          payload,
          getKeyValueStore(),
          tree,
          validateImage,
        );
        try {
          await updateConfig(restored.config);
        } catch (error) {
          try {
            await restored.rollback();
          } catch (rollbackError) {
            setStatus({
              ok: false,
              text: t("backup.errorRestoreRollbackFailed", {
                detail: errorDetail(error),
                rollbackDetail: errorDetail(rollbackError),
              }),
            });
            return;
          }
          setStatus({
            ok: false,
            text: t("backup.errorRestoreRolledBack", { detail: errorDetail(error) }),
          });
          return;
        }
        broadcast({ type: "wallpaper-changed" });
        broadcast({ type: "custom-icons-changed" });
        setStatus({ ok: true, text: t("backup.restored") });
      } catch (error) {
        let text: string;
        if (!(error instanceof BackupError)) {
          text = t("backup.errorRestore", { detail: errorDetail(error) });
        } else if (error.kind === "json") {
          text = t("backup.errorJson");
        } else {
          text = t("backup.errorFormat", { detail: error.detail });
        }
        setStatus({ ok: false, text });
      }
    });
  };

  return (
    <>
      <SectionTitle>{t("settings.nav.backup")}</SectionTitle>
      <Group title={t("backup.backup")}>
        <Hint>{t("backup.backupHint")}</Hint>
        <div className="flex items-center gap-3">
          <Button primary disabled={busy} onClick={() => void backup()}>
            {t("backup.backup")}
          </Button>
        </div>
      </Group>
      <Group title={t("backup.restore")}>
        <Hint>{t("backup.restoreHint")}</Hint>
        <div className="flex items-center gap-3">
          <Button disabled={busy} onClick={() => fileRef.current?.click()}>
            {t("backup.restore")}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            data-testid="restore-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void restore(file);
            }}
          />
        </div>
      </Group>
      {status && (
        <p
          className={status.ok ? "text-muted-foreground text-sm" : "text-destructive text-sm"}
          role={status.ok ? "status" : "alert"}
          data-testid="backup-status"
        >
          {status.text}
        </p>
      )}
    </>
  );
}
