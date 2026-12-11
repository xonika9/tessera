import { BookmarkPlus, Check, ExternalLink, Settings } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { getPlatform } from "#app/platform/index";
import type { ActiveTab } from "#app/platform/types";
import { CONFIG_STORAGE_KEY, parseStoredConfig, type TesseraConfig } from "#app/shared/config";
import { createTranslator, resolveLocale } from "#app/shared/i18n";
import { type FolderOption, listFolders } from "#app/shared/tree";

type View = { kind: "menu" } | { kind: "form"; tab: ActiveTab } | { kind: "saved"; folder: string };

/** Pages Chrome refuses to bookmark or that make no sense as tiles. */
const isBookmarkable = (url: string) => /^(https?|file|ftp):/i.test(url);

export function PopupApp() {
  const platform = getPlatform();
  const [config, setConfig] = useState<TesseraConfig | null>(null);
  const [folders, setFolders] = useState<FolderOption[]>([]);
  const [view, setView] = useState<View>({ kind: "menu" });
  const [title, setTitle] = useState("");
  const [folderId, setFolderId] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const loaded = parseStoredConfig(await platform.storage.get(CONFIG_STORAGE_KEY));
      const list = listFolders(await platform.bookmarks.getTree());
      setConfig(loaded);
      setFolders(list);
      setFolderId(
        list.some((f) => f.id === loaded.popup.folderId)
          ? loaded.popup.folderId
          : (list[0]?.id ?? ""),
      );
    })();
  }, [platform]);

  const t = useMemo(
    () =>
      createTranslator(resolveLocale(config?.language ?? "auto", platform.i18n.getUILanguage())),
    [config?.language, platform],
  );

  useEffect(() => {
    if (config)
      document.documentElement.lang = resolveLocale(config.language, platform.i18n.getUILanguage());
  }, [config, platform]);

  const openPage = (path: string) => {
    void platform.tabs.openExtensionPage(path).then(() => {
      if (platform.isExtension) window.close();
    });
  };

  const startBookmark = async () => {
    const tab = await platform.tabs.getActive();
    if (!tab || !isBookmarkable(tab.url)) {
      setError(t("popup.noTab"));
      return;
    }
    setError(null);
    setTitle(tab.title);
    setView({ kind: "form", tab });
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (view.kind !== "form" || !config) return;
    await platform.bookmarks.create({
      parentId: folderId,
      title: title.trim() || view.tab.url,
      url: view.tab.url,
    });
    const next = { ...config, popup: { folderId } };
    await platform.storage.set(CONFIG_STORAGE_KEY, next);
    setConfig(next);
    setView({ kind: "saved", folder: folders.find((f) => f.id === folderId)?.title ?? "" });
  };

  if (!config) return <div className="popup" />;

  if (view.kind === "form") {
    return (
      <form className="popup popup-form" onSubmit={(e) => void save(e)} data-testid="popup-form">
        <label className="popup-field">
          <span>{t("popup.name")}</span>
          <input
            className="dialog-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="popup-field">
          <span>{t("popup.folder")}</span>
          <select
            className="settings-select"
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
          >
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {`${" ".repeat(f.depth)}${f.title}`}
              </option>
            ))}
          </select>
        </label>
        <div className="popup-actions">
          <button type="button" className="dialog-button" onClick={() => setView({ kind: "menu" })}>
            {t("popup.cancel")}
          </button>
          <button type="submit" className="dialog-button dialog-button--primary">
            {t("popup.save")}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="popup popup-menu">
      <button type="button" onClick={() => openPage("newtab.html")} className="popup-item">
        <ExternalLink aria-hidden />
        <span>{t("popup.openNewTab")}</span>
      </button>
      <button type="button" onClick={() => void startBookmark()} className="popup-item">
        <BookmarkPlus aria-hidden />
        <span>{t("popup.bookmarkTab")}</span>
      </button>
      {view.kind === "saved" && (
        <p className="popup-note popup-note--ok" role="status">
          <Check aria-hidden />
          {t("popup.saved", { folder: view.folder })}
        </p>
      )}
      {error && (
        <p className="popup-note popup-note--error" role="alert">
          {error}
        </p>
      )}
      <hr className="context-menu-divider" />
      <button type="button" onClick={() => openPage("newtab.html#settings")} className="popup-item">
        <Settings aria-hidden />
        <span>{t("popup.settings")}</span>
      </button>
    </div>
  );
}
