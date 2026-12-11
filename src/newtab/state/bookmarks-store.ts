import { create } from "zustand";
import { getPlatform } from "#app/platform/index";
import type { BookmarkNode } from "#app/platform/types";
import {
  getRootFolders,
  indexTree,
  type NodeIndex,
  pathToFolder,
  sanitizePath,
} from "#app/shared/tree";

interface BookmarksState {
  tree: BookmarkNode[];
  index: NodeIndex;
  loaded: boolean;
  /** Folder ids from the active top-level folder down to the folder shown in the grid. */
  path: string[];
  openRoot(id: string): void;
  openFolder(id: string): void;
  /** Truncates the path so `id` becomes the current folder (breadcrumb navigation). */
  goTo(id: string): void;
  goUp(): boolean;
}

export const useBookmarksStore = create<BookmarksState>((set, get) => ({
  tree: [],
  index: new Map(),
  loaded: false,
  path: [],
  openRoot(id) {
    set({ path: [id] });
  },
  openFolder(id) {
    const { index, path } = get();
    const node = index.get(id);
    if (!node) return;
    const current = path[path.length - 1];
    if (node.parentId === current) {
      set({ path: [...path, id] });
      return;
    }
    const full = pathToFolder(index, id);
    if (full) set({ path: full });
  },
  goTo(id) {
    const { path } = get();
    const at = path.indexOf(id);
    if (at >= 0) set({ path: path.slice(0, at + 1) });
  },
  goUp() {
    const { path } = get();
    if (path.length <= 1) return false;
    set({ path: path.slice(0, -1) });
    return true;
  },
}));

export function startBookmarksSync(): () => void {
  const { bookmarks } = getPlatform();
  const load = async () => {
    const tree = await bookmarks.getTree();
    const index = indexTree(tree);
    const roots = getRootFolders(tree);
    const current = sanitizePath(index, useBookmarksStore.getState().path);
    const path = current.length > 0 ? current : roots[0] ? [roots[0].id] : [];
    useBookmarksStore.setState({ tree, index, path, loaded: true });
  };
  void load();
  return bookmarks.subscribe(() => void load());
}

export function useCurrentFolder(): BookmarkNode | undefined {
  return useBookmarksStore((s) => s.index.get(s.path[s.path.length - 1] ?? ""));
}
