import { create } from "zustand";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import { getPlatform } from "#app/platform/index";
import type { BookmarkNode } from "#app/platform/types";
import type { TesseraConfig } from "#app/shared/config";
import { visibleDockItems } from "#app/shared/layout";
import {
  currentPathTo,
  getRootFolders,
  indexTree,
  isFolder,
  type NodeIndex,
  pathToFolder,
} from "#app/shared/tree";
import { folderIdFromHash } from "#app/shared/url";

interface BookmarksState {
  tree: BookmarkNode[];
  index: NodeIndex;
  loaded: boolean;
  /** The last tree read failed; a loaded tree still keeps its last good snapshot. */
  error: boolean;
  /** Folder ids from the active top-level folder down to the folder shown in the grid. */
  path: string[];
  /** One-shot request to focus the first tile of the folder just opened explicitly. */
  focusFirstTileFor: string | null;
  openRoot(id: string): void;
  openFolder(id: string, options?: { focusFirstTile?: boolean }): void;
  clearFocusFirstTileRequest(): void;
  /** Truncates the path so `id` becomes the current folder (breadcrumb navigation). */
  goTo(id: string): void;
  goUp(): boolean;
}

export const useBookmarksStore = create<BookmarksState>((set, get) => ({
  tree: [],
  index: new Map(),
  loaded: false,
  error: false,
  path: [],
  focusFirstTileFor: null,
  openRoot(id) {
    const { path } = get();
    if (path.length === 1 && path[0] === id) return;
    set({ path: [id] });
  },
  openFolder(id, options) {
    const { index, path } = get();
    const node = index.get(id);
    if (!node || !isFolder(node)) return;
    const current = path[path.length - 1];
    const focus = options?.focusFirstTile ? { focusFirstTileFor: id } : {};
    if (node.parentId === current) {
      set({ path: [...path, id], ...focus });
      return;
    }
    const full = pathToFolder(index, id);
    if (full) set({ path: full, ...focus });
  },
  clearFocusFirstTileRequest() {
    if (get().focusFirstTileFor !== null) set({ focusFirstTileFor: null });
  },
  goTo(id) {
    const { path } = get();
    const at = path.indexOf(id);
    if (at >= 0 && at < path.length - 1) set({ path: path.slice(0, at + 1) });
  },
  goUp() {
    const { path } = get();
    if (path.length <= 1) return false;
    set({ path: path.slice(0, -1) });
    return true;
  },
}));

/** `#folder=<id>` opens a specific folder (used by "Open in new tab/window" on folders). */
export function folderFromHash(index: NodeIndex): string[] | null {
  if (typeof window === "undefined") return null;
  const id = folderIdFromHash(window.location.hash);
  return id ? pathToFolder(index, id) : null;
}

/** Ids a user can currently act on: the grid's folder children plus the visible dock tiles. */
export function visibleBookmarkIds(
  index: NodeIndex,
  path: readonly string[],
  config: TesseraConfig,
): Set<string> {
  const visible = new Set<string>();
  const gridFolder = index.get(path[path.length - 1] ?? "");
  for (const child of gridFolder?.children ?? []) visible.add(child.id);
  if (config.dock.enabled) {
    const dockFolder = index.get(config.dock.folderId);
    if (dockFolder && isFolder(dockFolder)) {
      for (const child of visibleDockItems(dockFolder.children, config.layout.maxColumns)) {
        visible.add(child.id);
      }
    }
  }
  return visible;
}

/** `visibleBookmarkIds` for what this page shows right now. */
function currentVisibleIds(): Set<string> {
  const { index, path } = useBookmarksStore.getState();
  return visibleBookmarkIds(index, path, useConfigStore.getState().config);
}

/** Selected ids the user can see now, so an action never touches a hidden bookmark. */
export function visibleSelection(): string[] {
  const visible = currentVisibleIds();
  return useUiStore.getState().selection.ids.filter((id) => visible.has(id));
}

let retryBookmarks: (() => void) | null = null;

/** Retries the active bookmark sync after a failed tree read. */
export function retryBookmarksSync(): void {
  retryBookmarks?.();
}

export function startBookmarksSync(): () => void {
  const { bookmarks } = getPlatform();
  let alive = true;
  const load = async () => {
    const tree = await bookmarks.getTree();
    if (!alive) return;
    const index = indexTree(tree);
    const roots = getRootFolders(tree);
    const state = useBookmarksStore.getState();
    const current = currentPathTo(index, state.path) ?? [];
    const fromHash = state.loaded ? null : folderFromHash(index);
    const path = fromHash ?? (current.length > 0 ? current : roots[0] ? [roots[0].id] : []);
    useBookmarksStore.setState({ tree, index, path, loaded: true, error: false });
    useUiStore.getState().reconcileBookmarks(currentVisibleIds(), index);
  };
  // One reload at a time; changes arriving meanwhile collapse into a single follow-up
  // reload. This keeps a burst of events (moving a selection) from piling up `getTree`
  // calls and an older tree from landing after a newer one. A failed read still lets the
  // coalesced reload run next, and keeps the last good snapshot for loaded pages.
  let running = false;
  let again = false;
  const refresh = async () => {
    if (!alive) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        try {
          await load();
        } catch {
          if (alive) useBookmarksStore.setState({ error: true });
        }
      } while (again && alive);
    } finally {
      running = false;
    }
  };
  const retry = () => void refresh();
  retryBookmarks = retry;
  void refresh();
  const stop = bookmarks.subscribe(() => void refresh());
  // Hiding the dock, switching its folder, or narrowing it takes selected tiles off screen.
  const stopConfig = useConfigStore.subscribe(({ config }, { config: previous }) => {
    if (config.dock === previous.dock && config.layout === previous.layout) return;
    const { loaded, index } = useBookmarksStore.getState();
    if (loaded) useUiStore.getState().reconcileBookmarks(currentVisibleIds(), index);
  });
  return () => {
    alive = false;
    if (retryBookmarks === retry) retryBookmarks = null;
    stop();
    stopConfig();
  };
}

export function useCurrentFolder(): BookmarkNode | undefined {
  return useBookmarksStore((s) => s.index.get(s.path[s.path.length - 1] ?? ""));
}
