import { anchorFor, canMoveInto, planMoves } from "#app/newtab/dnd/plan";
import { deleteCustomIcon } from "#app/newtab/favicon/custom-icons";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { pasteClipboard } from "#app/newtab/state/clipboard";
import { useUiStore } from "#app/newtab/state/ui-store";
import { getPlatform } from "#app/platform/index";
import type { BookmarkNode } from "#app/platform/types";
import { folderHash } from "#app/shared/url";

const node = (id: string) => useBookmarksStore.getState().index.get(id);

/** URLs of the given bookmarks plus the direct bookmark children of given folders. */
export function collectUrls(ids: string[]): string[] {
  const urls: string[] = [];
  for (const id of ids) {
    const n = node(id);
    if (!n) continue;
    if (n.url !== undefined) urls.push(n.url);
    else for (const child of n.children ?? []) if (child.url !== undefined) urls.push(child.url);
  }
  return urls;
}

export function openUrls(urls: string[], target: "tab" | "window" | "incognito") {
  void getPlatform().tabs.openMany(urls, target);
}

/** This New Tab page showing `folderId` (used by "Open in new tab/window" on folders). */
export function folderPageUrl(folderId: string): string {
  const url = new URL(window.location.href);
  url.hash = folderHash(folderId);
  return url.toString();
}

export function openBookmarkManager() {
  void getPlatform().tabs.open("chrome://bookmarks/");
}

export function cutOrCopy(mode: "cut" | "copy", ids: string[]) {
  if (ids.length > 0) useUiStore.getState().setClipboard({ mode, ids });
}

export async function paste(parentId: string, afterId?: string) {
  const { clipboard, setClipboard } = useUiStore.getState();
  if (!clipboard) return;
  const ok = await pasteClipboard(
    getPlatform().bookmarks,
    useBookmarksStore.getState().index,
    clipboard,
    { parentId, afterId },
  );
  if (ok && clipboard.mode === "cut") setClipboard(null);
}

export async function deleteNodes(ids: string[]) {
  const { bookmarks } = getPlatform();
  for (const id of ids) {
    await bookmarks.removeTree(id);
    void deleteCustomIcon(id);
  }
  const ui = useUiStore.getState();
  ui.clearSelection();
  if (ui.clipboard) {
    const rest = ui.clipboard.ids.filter((id) => !ids.includes(id));
    ui.setClipboard(rest.length > 0 ? { ...ui.clipboard, ids: rest } : null);
  }
}

export type DropTarget =
  | { kind: "into"; folderId: string }
  | { kind: "reorder"; parentId: string; overId: string | null; side: "before" | "after" };

export function isValidDrop(ids: string[], target: DropTarget): boolean {
  const { index } = useBookmarksStore.getState();
  const folderId = target.kind === "into" ? target.folderId : target.parentId;
  return canMoveInto(index, ids, folderId);
}

/** Moves dragged nodes into a folder (appended) or to a slot next to another tile. */
export async function dropNodes(ids: string[], target: DropTarget) {
  if (!isValidDrop(ids, target)) return;
  const { bookmarks } = getPlatform();
  if (target.kind === "into") {
    for (const id of ids) {
      if (node(id)?.parentId !== target.folderId)
        await bookmarks.move(id, { parentId: target.folderId });
    }
    return;
  }
  const parent = node(target.parentId);
  const children = (parent?.children ?? []).map((c: BookmarkNode) => c.id);
  const anchor =
    target.overId === null ? null : anchorFor(children, ids, target.overId, target.side);
  for (const move of planMoves(children, ids, anchor)) {
    await bookmarks.move(move.id, { parentId: target.parentId, index: move.index });
  }
}
