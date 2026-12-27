import { useEffect } from "react";
import { cutOrCopy, paste, undoLast } from "#app/newtab/actions";
import { Background } from "#app/newtab/components/Background";
import { BookmarkGrid } from "#app/newtab/components/BookmarkGrid";
import { Dock } from "#app/newtab/components/Dock";
import { LoadError } from "#app/newtab/components/LoadError";
import { DragGhost, Marquee } from "#app/newtab/components/Overlays";
import { Toaster } from "#app/newtab/components/Toaster";
import { TopBar } from "#app/newtab/components/TopBar";
import { DialogHost } from "#app/newtab/dialogs/DialogHost";
import { reloadAllCustomIcons, reloadCustomIcon } from "#app/newtab/favicon/custom-icons";
import {
  forgetFaviconHost,
  forgetFaviconMemory,
  startFaviconConfigSync,
} from "#app/newtab/favicon/favicon-visual";
import { useDocumentLanguage, useDocumentTitle } from "#app/newtab/i18n";
import {
  appendSearchKey,
  type OverlayKind,
  resolveEditShortcut,
  resolveGlobalKey,
  shouldCloseOverlayOnEscape,
} from "#app/newtab/keyboard";
import {
  contextMenuEntry,
  Preloadable,
  preloadInteractionChunks,
  searchOverlayEntry,
} from "#app/newtab/lazy-components";
import { beginMarquee } from "#app/newtab/marquee";
import { openContextMenu } from "#app/newtab/menus";
import {
  retryBookmarksSync,
  startBookmarksSync,
  useBookmarksStore,
  useCurrentFolder,
  visibleSelection,
} from "#app/newtab/state/bookmarks-store";
import { retryConfigSync, startConfigSync, useConfigStore } from "#app/newtab/state/config-store";
import { startHistorySync } from "#app/newtab/state/history-sync";
import { startRecentsSync } from "#app/newtab/state/recents";
import { hasOverlay, useUiStore } from "#app/newtab/state/ui-store";
import { reloadWallpaper } from "#app/newtab/state/wallpaper-revision";
import { useApplyTheme } from "#app/newtab/theme/useApplyTheme";
import { onBroadcast } from "#app/shared/broadcast";

/** Mounts the menu only while open, so its module graph stays out of the startup chunk. */
function LazyContextMenu() {
  const open = useUiStore((s) => s.menu !== null);
  if (!open) return null;
  return <Preloadable entry={contextMenuEntry} />;
}

function LazySearchOverlay() {
  const open = useUiStore((s) => s.search.open);
  if (!open) return null;
  return <Preloadable entry={searchOverlayEntry} />;
}

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

const OVERLAY_SELECTORS: Record<OverlayKind, string> = {
  menu: '[data-slot="context-menu-content"]',
  dialog: '[data-slot="dialog-content"]',
  search: '[data-testid="search-overlay"]',
};

/** Base UI renders the popup only once the lazy chunk has loaded and mounted. */
const isOverlayMounted = (overlay: OverlayKind) =>
  document.querySelector(OVERLAY_SELECTORS[overlay]) !== null;

/** The tile that has keyboard focus, if any. */
function focusedTileId(): string | null {
  const active = document.activeElement;
  return active instanceof HTMLElement
    ? (active.closest<HTMLElement>("[data-node-id]")?.dataset.nodeId ?? null)
    : null;
}

/** Global shortcuts; menus, dialogs, and search handle their own keys while open. */
function handleKeyDown(event: KeyboardEvent) {
  if (event.defaultPrevented) return;
  const ui = useUiStore.getState();
  const overlay: OverlayKind | null =
    ui.menu !== null ? "menu" : ui.dialog !== null ? "dialog" : ui.search.open ? "search" : null;
  // Cover the first-open window while a lazy overlay chunk is still loading: its own
  // Escape handler is not mounted yet, so close it here. Once mounted, Base UI owns Escape
  // (including IME composition, where Escape only cancels the composition).
  if (event.key === "Escape" && overlay !== null) {
    if (!shouldCloseOverlayOnEscape(event, overlay, isOverlayMounted(overlay))) return;
    event.preventDefault();
    if (overlay === "menu") ui.closeMenu();
    else if (overlay === "dialog") ui.closeDialog();
    else ui.closeSearch();
    return;
  }
  // While the lazy search chunk is still loading, no input is mounted to receive keys:
  // buffer printable characters and Backspace into the query instead of dropping them.
  if (ui.search.open && !isEditable(event.target) && !isOverlayMounted("search")) {
    const next = appendSearchKey(ui.search.query, event);
    if (next !== null) {
      event.preventDefault();
      ui.setSearchQuery(next);
    }
    return;
  }
  if (hasOverlay() || isEditable(event.target)) return;
  // Search and other global shortcuts must not act before config and bookmarks load.
  if (!useConfigStore.getState().loaded || !useBookmarksStore.getState().loaded) return;
  const bookmarks = useBookmarksStore.getState();
  const folderId = bookmarks.path[bookmarks.path.length - 1];
  const mod = event.metaKey || event.ctrlKey;

  const global = resolveGlobalKey(event, {
    searchEnabled: useConfigStore.getState().config.search.enabled,
  });
  if (global) {
    event.preventDefault();
    if (global.type === "shortcuts") ui.openDialog({ kind: "shortcuts" });
    else ui.openSearch(global.query, global.caret);
    return;
  }

  // Edit shortcuts act on the selection, or on the focused tile when nothing is selected.
  // Selection ids are trimmed to what is visible now so a stale entry never joins a delete.
  const selected = visibleSelection();
  const focused = focusedTileId();
  const targets = selected.length > 0 ? selected : focused ? [focused] : [];
  const shortcut = resolveEditShortcut(event);

  if (event.key === "Escape") {
    if (selected.length > 0) ui.clearSelection();
    else bookmarks.goUp();
  } else if ((event.key === "Delete" || event.key === "Backspace") && targets.length > 0) {
    event.preventDefault();
    ui.openDialog({ kind: "delete", ids: targets });
  } else if (shortcut === "selectAll" && folderId) {
    event.preventDefault();
    ui.select((bookmarks.index.get(folderId)?.children ?? []).map((c) => c.id));
  } else if (shortcut === "cut" && targets.length > 0) {
    event.preventDefault();
    cutOrCopy("cut", targets);
  } else if (shortcut === "copy" && targets.length > 0) {
    event.preventDefault();
    cutOrCopy("copy", targets);
  } else if (shortcut === "paste" && folderId && ui.clipboard) {
    event.preventDefault();
    void paste(folderId);
  } else if (mod && !event.shiftKey && (event.key.toLowerCase() === "z" || event.code === "KeyZ")) {
    // `event.code` keeps it working on non-Latin layouts (Russian "я").
    event.preventDefault();
    void undoLast();
  }
}

export function App() {
  const configLoaded = useConfigStore((s) => s.loaded);
  const configError = useConfigStore((s) => s.error);
  const bookmarksLoaded = useBookmarksStore((s) => s.loaded);
  const bookmarksError = useBookmarksStore((s) => s.error);
  const folder = useCurrentFolder();
  const clearSelection = useUiStore((s) => s.clearSelection);

  useApplyTheme();
  useDocumentLanguage();
  useDocumentTitle();

  useEffect(() => {
    preloadInteractionChunks();
  }, []);

  useEffect(() => {
    const stopFavicons = startFaviconConfigSync();
    const stopConfig = startConfigSync();
    const stopBookmarks = startBookmarksSync();
    const stopHistory = startHistorySync();
    const stopRecents = startRecentsSync();
    return () => {
      stopRecents();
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
  const failed = !ready && (configError || bookmarksError);
  const retry = () => {
    if (useConfigStore.getState().error) retryConfigSync();
    if (useBookmarksStore.getState().error) retryBookmarksSync();
  };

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
      {failed && (
        <div className="app">
          <LoadError onRetry={retry} className="flex-1" />
        </div>
      )}
      <Marquee />
      <DragGhost />
      <LazyContextMenu />
      <LazySearchOverlay />
      <DialogHost />
      <Toaster />
    </>
  );
}
