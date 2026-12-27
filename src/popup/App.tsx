import { BookmarkPlus, Check, ExternalLink, Settings } from "lucide-react";
import { type FormEvent, lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "#app/components/ui/button";
import { Separator } from "#app/components/ui/separator";
import { LoadError } from "#app/newtab/components/LoadError";
import { useDocumentLanguage, useT } from "#app/newtab/i18n";
import { retryConfigSync, startConfigSync, useConfigStore } from "#app/newtab/state/config-store";
import { getPlatform } from "#app/platform/index";
import type { ActiveTab } from "#app/platform/types";
import { FoldersError, type FoldersStatus } from "#app/popup/FoldersError";
import { describeSaveError } from "#app/shared/errors";
import { type FolderOption, listFolders } from "#app/shared/tree";

type View = { kind: "menu" } | { kind: "form"; tab: ActiveTab } | { kind: "saved"; folder: string };

const isBookmarkable = (url: string) => /^(https?|file|ftp):/i.test(url);

const BookmarkForm = lazy(() =>
  import("#app/popup/BookmarkForm").then((module) => ({ default: module.BookmarkForm })),
);

/** Starts loading the form chunk before the view switches, so the first click feels instant. */
const preloadBookmarkForm = () => {
  void import("#app/popup/BookmarkForm").catch(() => undefined);
};

export function PopupApp() {
  const platform = getPlatform();
  const loaded = useConfigStore((s) => s.loaded);
  const configError = useConfigStore((s) => s.error);
  const [folders, setFolders] = useState<FolderOption[]>([]);
  const [foldersStatus, setFoldersStatus] = useState<FoldersStatus>("loading");
  const [view, setView] = useState<View>({ kind: "menu" });
  const [title, setTitle] = useState("");
  const [folderId, setFolderId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saveInFlight = useRef(false);
  const [opening, setOpening] = useState(false);
  const openInFlight = useRef(false);
  const t = useT();
  useDocumentLanguage();
  const folderRequest = useRef(0);

  useEffect(
    () => () => {
      folderRequest.current += 1;
    },
    [],
  );

  useEffect(() => startConfigSync(), []);

  const loadFolders = useCallback(() => {
    const requestId = ++folderRequest.current;
    setFoldersStatus("loading");
    setFolders([]);
    setFolderId("");
    platform.bookmarks.getTree().then(
      (tree) => {
        if (requestId !== folderRequest.current) return;
        const list = listFolders(tree, t("folder.untitled"));
        const remembered = useConfigStore.getState().config.popup.folderId;
        setFolders(list);
        setFolderId(list.some((f) => f.id === remembered) ? remembered : (list[0]?.id ?? ""));
        setFoldersStatus("ready");
      },
      () => {
        if (requestId !== folderRequest.current) return;
        setFoldersStatus("error");
      },
    );
  }, [platform, t]);

  useEffect(() => {
    if (!loaded) return;
    loadFolders();
  }, [loaded, loadFolders]);

  const closeAfter = (start: () => Promise<unknown>) => {
    if (openInFlight.current) return;
    openInFlight.current = true;
    setOpening(true);
    setError(null);
    let pending: Promise<unknown>;
    try {
      pending = start();
    } catch (failure) {
      pending = Promise.reject(failure);
    }
    pending.then(
      () => {
        if (platform.isExtension) {
          window.close();
          return;
        }
        openInFlight.current = false;
        setOpening(false);
      },
      (failure) => {
        console.warn("[tessera] couldn't open the page:", failure);
        openInFlight.current = false;
        setOpening(false);
        setError(t("popup.openFailed"));
      },
    );
  };

  const startBookmark = async () => {
    preloadBookmarkForm();
    let tab: ActiveTab | null;
    try {
      tab = await platform.tabs.getActive();
    } catch {
      setError(t("popup.tabError"));
      return;
    }
    if (!tab || !isBookmarkable(tab.url)) {
      setError(t("popup.noTab"));
      return;
    }
    setError(null);
    setTitle(tab.title);
    setView({ kind: "form", tab });
  };

  const folderExists = folders.some((f) => f.id === folderId);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (view.kind !== "form" || saveInFlight.current || !folderId || !folderExists) return;
    // A ref blocks a second synchronous submit before React can disable the button.
    saveInFlight.current = true;
    setSaving(true);
    try {
      await platform.bookmarks.create({
        parentId: folderId,
        title: title.trim() || view.tab.url,
        url: view.tab.url,
      });
      let warning: string | null = null;
      try {
        // Through the config store: validated, and applied to the latest config (not a copy
        // read when the popup opened), so changes made meanwhile elsewhere are kept.
        await useConfigStore
          .getState()
          .patchConfig((config) => ({ ...config, popup: { folderId } }));
      } catch (failure) {
        // The bookmark already exists; retrying would create a duplicate.
        console.warn("[tessera] saving the popup folder failed:", failure);
        warning = t("popup.folderNotSaved");
      }
      setError(warning);
      setView({ kind: "saved", folder: folders.find((f) => f.id === folderId)?.title ?? "" });
    } catch (failure) {
      setError(describeSaveError(failure, t));
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };

  if (!loaded) {
    if (configError) {
      return <LoadError onRetry={retryConfigSync} className="w-[280px]" />;
    }
    return <div className="w-[280px] p-2" />;
  }

  if (view.kind === "form") {
    return (
      <Suspense fallback={<div className="w-[280px] p-3" />}>
        <BookmarkForm
          title={title}
          onTitleChange={setTitle}
          folders={folders}
          folderId={folderId}
          foldersStatus={foldersStatus}
          onFolderChange={setFolderId}
          error={error}
          saving={saving}
          folderExists={folderExists}
          onSubmit={(event) => void save(event)}
          onCancel={() => setView({ kind: "menu" })}
          onRetryFolders={loadFolders}
        />
      </Suspense>
    );
  }

  return (
    <div className="flex w-[280px] flex-col gap-0.5 p-1.5">
      <Button
        variant="ghost"
        className="popup-item justify-start font-normal"
        disabled={opening}
        onClick={() => closeAfter(() => platform.tabs.openExtensionPage("newtab.html"))}
      >
        <ExternalLink data-icon="inline-start" aria-hidden />
        {t("popup.openNewTab")}
      </Button>
      <Button
        variant="ghost"
        className="popup-item justify-start font-normal"
        onPointerEnter={preloadBookmarkForm}
        onFocus={preloadBookmarkForm}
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
      {foldersStatus === "error" && (
        <FoldersError onRetry={loadFolders} className="px-2.5 py-1.5" />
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
        disabled={opening}
        onClick={() => closeAfter(() => platform.tabs.openSettings())}
      >
        <Settings data-icon="inline-start" aria-hidden />
        {t("popup.settings")}
      </Button>
    </div>
  );
}
