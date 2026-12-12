import { BookmarkPlus, Check, ExternalLink, Settings } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Button } from "#app/components/ui/button";
import { Input } from "#app/components/ui/input";
import { Label } from "#app/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#app/components/ui/select";
import { Separator } from "#app/components/ui/separator";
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

  if (!config) return <div className="w-[280px] p-2" />;

  if (view.kind === "form") {
    return (
      <form
        className="flex w-[280px] flex-col gap-3 p-3"
        onSubmit={(e) => void save(e)}
        data-testid="popup-form"
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="popup-title">{t("popup.name")}</Label>
          <Input
            id="popup-title"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="popup-folder">{t("popup.folder")}</Label>
          <Select
            items={folders.map((f) => ({ value: f.id, label: f.title }))}
            value={folderId}
            onValueChange={(next) => {
              if (next !== null) setFolderId(next);
            }}
          >
            <SelectTrigger id="popup-folder" className="w-full" data-testid="popup-folder">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                {folders.map((f) => (
                  <SelectItem
                    key={f.id}
                    value={f.id}
                    data-folder-id={f.id}
                    style={{ paddingLeft: `${6 + f.depth * 12}px` }}
                  >
                    {f.title}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setView({ kind: "menu" })}>
            {t("popup.cancel")}
          </Button>
          <Button type="submit">{t("popup.save")}</Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex w-[280px] flex-col gap-0.5 p-1.5">
      <Button
        variant="ghost"
        className="popup-item justify-start font-normal"
        onClick={() => openPage("newtab.html")}
      >
        <ExternalLink data-icon="inline-start" aria-hidden />
        {t("popup.openNewTab")}
      </Button>
      <Button
        variant="ghost"
        className="popup-item justify-start font-normal"
        onClick={() => void startBookmark()}
      >
        <BookmarkPlus data-icon="inline-start" aria-hidden />
        {t("popup.bookmarkTab")}
      </Button>
      {view.kind === "saved" && (
        <p
          className="flex items-center gap-2 px-2.5 py-1.5 text-muted-foreground text-sm"
          role="status"
        >
          <Check className="size-4 shrink-0 text-primary" aria-hidden />
          {t("popup.saved", { folder: view.folder })}
        </p>
      )}
      {error && (
        <p className="px-2.5 py-1.5 text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      <Separator className="my-1" />
      <Button
        variant="ghost"
        className="popup-item justify-start font-normal"
        onClick={() => {
          void platform.tabs.openSettings().then(() => {
            if (platform.isExtension) window.close();
          });
        }}
      >
        <Settings data-icon="inline-start" aria-hidden />
        {t("popup.settings")}
      </Button>
    </div>
  );
}
