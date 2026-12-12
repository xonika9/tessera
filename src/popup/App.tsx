import { BookmarkPlus, Check, ExternalLink, Settings } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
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
import { useDocumentLanguage, useT } from "#app/newtab/i18n";
import { startConfigSync, useConfigStore } from "#app/newtab/state/config-store";
import { getPlatform } from "#app/platform/index";
import type { ActiveTab } from "#app/platform/types";
import { type FolderOption, listFolders } from "#app/shared/tree";

type View = { kind: "menu" } | { kind: "form"; tab: ActiveTab } | { kind: "saved"; folder: string };

/** Pages Chrome refuses to bookmark or that make no sense as tiles. */
const isBookmarkable = (url: string) => /^(https?|file|ftp):/i.test(url);

export function PopupApp() {
  const platform = getPlatform();
  const loaded = useConfigStore((s) => s.loaded);
  const [folders, setFolders] = useState<FolderOption[]>([]);
  const [view, setView] = useState<View>({ kind: "menu" });
  const [title, setTitle] = useState("");
  const [folderId, setFolderId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const t = useT();
  useDocumentLanguage();

  useEffect(() => startConfigSync(), []);

  useEffect(() => {
    if (!loaded) return;
    void platform.bookmarks.getTree().then((tree) => {
      const list = listFolders(tree);
      const remembered = useConfigStore.getState().config.popup.folderId;
      setFolders(list);
      setFolderId(list.some((f) => f.id === remembered) ? remembered : (list[0]?.id ?? ""));
    });
  }, [loaded, platform]);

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
    if (view.kind !== "form" || saving || !folderId) return;
    setSaving(true);
    try {
      await platform.bookmarks.create({
        parentId: folderId,
        title: title.trim() || view.tab.url,
        url: view.tab.url,
      });
      // Through the config store: validated, and applied to the latest config (not a copy
      // read when the popup opened), so changes made meanwhile elsewhere are kept.
      await useConfigStore.getState().patchConfig((config) => ({ ...config, popup: { folderId } }));
      setError(null);
      setView({ kind: "saved", folder: folders.find((f) => f.id === folderId)?.title ?? "" });
    } catch (failure) {
      setError(
        t("dialog.failed", {
          detail: failure instanceof Error ? failure.message : String(failure),
        }),
      );
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) return <div className="w-[280px] p-2" />;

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
        {error && (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setView({ kind: "menu" })}>
            {t("popup.cancel")}
          </Button>
          <Button type="submit" disabled={saving || !folderId}>
            {t("popup.save")}
          </Button>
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
