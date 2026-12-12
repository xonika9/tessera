import { useEffect } from "react";
import { cutOrCopy, paste } from "#app/newtab/actions";
import { Background, reloadWallpaper } from "#app/newtab/components/Background";
import { BookmarkGrid } from "#app/newtab/components/BookmarkGrid";
import { ContextMenu } from "#app/newtab/components/ContextMenu";
import { Dock } from "#app/newtab/components/Dock";
import { DragGhost, Marquee } from "#app/newtab/components/Overlays";
import { SearchOverlay } from "#app/newtab/components/SearchOverlay";
import { TopBar } from "#app/newtab/components/TopBar";
import { DialogHost } from "#app/newtab/dialogs/DialogHost";
import { reloadAllCustomIcons, reloadCustomIcon } from "#app/newtab/favicon/custom-icons";
import {
  forgetFaviconHost,
  forgetFaviconMemory,
  startFaviconConfigSync,
} from "#app/newtab/favicon/favicon-visual";
import { useDocumentLanguage } from "#app/newtab/i18n";
import { beginMarquee } from "#app/newtab/marquee";
import { openContextMenu } from "#app/newtab/menus";
import {
  startBookmarksSync,
  useBookmarksStore,
  useCurrentFolder,
} from "#app/newtab/state/bookmarks-store";
import { startConfigSync, useConfigStore } from "#app/newtab/state/config-store";
import { startHistorySync } from "#app/newtab/state/history-sync";
import { hasOverlay, useUiStore } from "#app/newtab/state/ui-store";
import { useApplyTheme } from "#app/newtab/theme/useApplyTheme";
import { onBroadcast } from "#app/shared/broadcast";

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** Global shortcuts; menus, dialogs, and search handle their own keys while open. */
function handleKeyDown(event: KeyboardEvent) {
  if (event.defaultPrevented || hasOverlay() || isEditable(event.target)) return;
  const ui = useUiStore.getState();
  const bookmarks = useBookmarksStore.getState();
  const folderId = bookmarks.path[bookmarks.path.length - 1];
  const selected = ui.selection.ids;
  const mod = event.metaKey || event.ctrlKey;

  if (event.key === "Escape") {
    if (selected.length > 0) ui.clearSelection();
    else bookmarks.goUp();
  } else if ((event.key === "Delete" || event.key === "Backspace") && selected.length > 0) {
    event.preventDefault();
    ui.openDialog({ kind: "delete", ids: selected });
  } else if (mod && event.key.toLowerCase() === "a" && folderId) {
    event.preventDefault();
    ui.select((bookmarks.index.get(folderId)?.children ?? []).map((c) => c.id));
  } else if (mod && event.key.toLowerCase() === "x" && selected.length > 0) {
    cutOrCopy("cut", selected);
  } else if (mod && event.key.toLowerCase() === "c" && selected.length > 0) {
    cutOrCopy("copy", selected);
  } else if (mod && event.key.toLowerCase() === "v" && folderId) {
    void paste(folderId);
  }
}

export function App() {
  const configLoaded = useConfigStore((s) => s.loaded);
  const bookmarksLoaded = useBookmarksStore((s) => s.loaded);
  const folder = useCurrentFolder();
  const clearSelection = useUiStore((s) => s.clearSelection);

  useApplyTheme();
  useDocumentLanguage();

  useEffect(() => {
    const stopFavicons = startFaviconConfigSync();
    const stopConfig = startConfigSync();
    const stopBookmarks = startBookmarksSync();
    const stopHistory = startHistorySync();
    return () => {
      stopHistory();
      stopFavicons();
      stopConfig();
      stopBookmarks();
    };
  }, []);

  useEffect(
    () =>
      // State the settings window changes outside the config (see `src/shared/broadcast.ts`).
      onBroadcast((message) => {
        if (message.type === "wallpaper-changed") reloadWallpaper();
        else if (message.type === "custom-icons-changed") reloadAllCustomIcons();
        else if (message.type === "custom-icon-changed") reloadCustomIcon(message.id);
        else if (message.type === "favicon-cache-cleared") forgetFaviconMemory();
        else if (message.type === "favicon-refreshed") forgetFaviconHost(message.host);
      }),
    [],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Selection belongs to the folder it was made in.
  const folderId = folder?.id;
  useEffect(() => {
    if (folderId !== undefined) clearSelection();
  }, [folderId, clearSelection]);

  const ready = configLoaded && bookmarksLoaded;

  return (
    <>
      <Background />
      {ready && (
        <div className="app">
          <TopBar />
          <main
            className="main"
            data-testid="main"
            data-folder-id={folder?.id}
            data-drop-container={folder?.id}
            onPointerDown={beginMarquee}
            onContextMenu={(event) => folder && openContextMenu(event, folder.id)}
          >
            <BookmarkGrid items={folder?.children ?? []} />
          </main>
          <Dock />
        </div>
      )}
      <Marquee />
      <DragGhost />
      <ContextMenu />
      <SearchOverlay />
      <DialogHost />
    </>
  );
}
