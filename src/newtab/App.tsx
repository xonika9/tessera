import { useEffect } from "react";
import { cutOrCopy, paste } from "#app/newtab/actions";
import { Background } from "#app/newtab/components/Background";
import { BookmarkGrid } from "#app/newtab/components/BookmarkGrid";
import { ContextMenu } from "#app/newtab/components/ContextMenu";
import { Dock } from "#app/newtab/components/Dock";
import { DragGhost, Marquee } from "#app/newtab/components/Overlays";
import { SearchOverlay } from "#app/newtab/components/SearchOverlay";
import { TopBar } from "#app/newtab/components/TopBar";
import { DialogHost } from "#app/newtab/dialogs/DialogHost";
import { startFaviconConfigSync } from "#app/newtab/favicon/favicon-visual";
import { useDocumentLanguage } from "#app/newtab/i18n";
import { beginMarquee, openContextMenu } from "#app/newtab/interaction";
import { SettingsWindow } from "#app/newtab/settings/SettingsWindow";
import {
  startBookmarksSync,
  useBookmarksStore,
  useCurrentFolder,
} from "#app/newtab/state/bookmarks-store";
import { startConfigSync, useConfigStore } from "#app/newtab/state/config-store";
import { hasOverlay, SETTINGS_SECTIONS, useUiStore } from "#app/newtab/state/ui-store";
import { useApplyTheme } from "#app/newtab/theme/useApplyTheme";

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
    return () => {
      stopFavicons();
      stopConfig();
      stopBookmarks();
    };
  }, []);

  useEffect(() => {
    // `newtab.html#settings` (from the toolbar popup) or `#settings=backup` opens settings.
    const openFromHash = () => {
      const match = /^#settings(?:=(\w+))?$/.exec(window.location.hash);
      if (!match) return;
      const section = SETTINGS_SECTIONS.find((name) => name === match[1]);
      useUiStore.getState().openSettings(section);
      history.replaceState(null, "", window.location.pathname + window.location.search);
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, []);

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
      <SettingsWindow />
    </>
  );
}
