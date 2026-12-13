import { anchorFor, canMoveInto, planMoves } from "#app/newtab/dnd/plan";
import { deleteCustomIcon, setCustomIcon } from "#app/newtab/favicon/custom-icons";
import { getT } from "#app/newtab/i18n";
import {
  changedPositions,
  deletedNodeIds,
  type PositionItem,
  restoreDeleted,
  restorePositions,
  snapshotDeleted,
  snapshotPositions,
} from "#app/newtab/state/bookmark-history";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { pasteClipboard } from "#app/newtab/state/clipboard";
import { dismissToast, showToast } from "#app/newtab/state/toast-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import { popUndo, pushUndo } from "#app/newtab/state/undo-stack";
import { getPlatform } from "#app/platform/index";
import type { BookmarkNode } from "#app/platform/types";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { indexTree } from "#app/shared/tree";
import { folderHash } from "#app/shared/url";

const node = (id: string) => useBookmarksStore.getState().index.get(id);

/** Opening more pages than this at once asks for confirmation first. */
export const OPEN_CONFIRM_THRESHOLD = 15;

/** URLs of the given bookmarks plus every bookmark inside the given folders (nested too). */
export function collectUrls(ids: string[]): string[] {
  const urls: string[] = [];
  const walk = (n: BookmarkNode) => {
    if (n.url !== undefined) urls.push(n.url);
    else for (const child of n.children ?? []) walk(child);
  };
  for (const id of ids) {
    const n = node(id);
    if (n) walk(n);
  }
  return urls;
}

export function openUrls(urls: string[], target: "tab" | "window" | "incognito") {
  void getPlatform().tabs.openMany(urls, target);
}

/** Like `openUrls`, but asks first when a lot of pages would open at once. */
export function openUrlsConfirmed(urls: string[], target: "tab" | "window" | "incognito") {
  if (urls.length > OPEN_CONFIRM_THRESHOLD) {
    useUiStore.getState().openDialog({ kind: "open-many", urls, target });
    return;
  }
  openUrls(urls, target);
}

/** Records an undoable bookmark edit and offers Undo in a toast. */
export function recordUndo(message: string, run: () => Promise<void>) {
  pushUndo({ run });
  showToast({
    message,
    action: { label: getT()("toast.undo"), run: () => void undoLast() },
  });
}

/** Reverts the most recent recorded edit (`⌘Z` / `Ctrl+Z` and the toast's Undo button). */
export async function undoLast(): Promise<boolean> {
  const entry = popUndo();
  if (!entry) return false;
  const t = getT();
  dismissToast();
  try {
    await entry.run();
    showToast({ message: t("toast.undone") });
  } catch (failure) {
    console.warn("[tessera] undo failed:", failure);
    showToast({ message: t("toast.undoFailed") });
  }
  return true;
}

/** Undo for a rename/URL edit. */
export function recordEdit(id: string, previous: { title: string; url?: string }, title: string) {
  recordUndo(getT()("toast.edited", { title }), async () => {
    await getPlatform().bookmarks.update(id, { title: previous.title, url: previous.url });
  });
}

/** After a move, offers Undo if anything actually changed place. */
async function recordMove(before: PositionItem[]) {
  if (before.length === 0) return;
  const { bookmarks } = getPlatform();
  const after = indexTree(await bookmarks.getTree());
  if (changedPositions(after, before).length === 0) return;
  const t = getT();
  const first = after.get(before[0]?.id ?? "");
  recordUndo(
    before.length === 1
      ? t("toast.movedOne", { title: first?.title || first?.url || "" })
      : t("toast.movedMany", { count: before.length }),
    () => restorePositions(bookmarks, before),
  );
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

/** Copy also puts the links on the system clipboard (one per line) so they can be pasted anywhere. */
async function copyLinks(ids: string[]) {
  const urls = collectUrls(ids);
  if (urls.length === 0) return;
  const t = getT();
  try {
    await navigator.clipboard.writeText(urls.join("\n"));
    showToast({ message: t("toast.copied", { count: urls.length }), durationMs: 2500 });
  } catch (failure) {
    console.warn("[tessera] clipboard write failed:", failure);
    showToast({ message: t("toast.copyFailed"), durationMs: 4000 });
  }
}

export function cutOrCopy(mode: "cut" | "copy", ids: string[]) {
  if (ids.length === 0) return;
  useUiStore.getState().setClipboard({ mode, ids });
  // Called synchronously from the click / key press so the browser still sees the user gesture.
  if (mode === "copy") void copyLinks(ids);
}

export async function paste(parentId: string, afterId?: string) {
  const { clipboard, setClipboard } = useUiStore.getState();
  if (!clipboard) return;
  const { bookmarks } = getPlatform();
  const { index } = useBookmarksStore.getState();
  const before = clipboard.mode === "cut" ? snapshotPositions(index, clipboard.ids) : [];
  const copies: string[] = [];
  const ok = await pasteClipboard(bookmarks, index, clipboard, { parentId, afterId }, (id) =>
    copies.push(id),
  );
  if (!ok) return;
  if (clipboard.mode === "cut") {
    setClipboard(null);
    await recordMove(before);
  } else if (copies.length > 0) {
    const t = getT();
    const source = index.get(clipboard.ids[0] ?? "");
    recordUndo(
      copies.length === 1
        ? t("toast.pastedOne", { title: source?.title || source?.url || "" })
        : t("toast.pastedMany", { count: copies.length }),
      async () => {
        for (const id of copies) await bookmarks.removeTree(id).catch(() => undefined);
      },
    );
  }
}

/** Custom icons (stored by bookmark id) of the given nodes, for restoring them on Undo. */
async function readCustomIcons(ids: string[]): Promise<Map<string, Blob>> {
  const store = getKeyValueStore();
  const found = new Map<string, Blob>();
  await Promise.all(
    ids.map(async (id) => {
      const blob = await store.get<Blob>(`${KV_KEYS.iconPrefix}${id}`).catch(() => undefined);
      if (blob) found.set(id, blob);
    }),
  );
  return found;
}

export async function deleteNodes(ids: string[]) {
  const { bookmarks } = getPlatform();
  const items = snapshotDeleted(useBookmarksStore.getState().index, ids);
  // Read before the delete starts; Undo is registered right after the delete, without waiting.
  const iconsRead = readCustomIcons(deletedNodeIds(items));
  for (const id of ids) await bookmarks.removeTree(id);
  void iconsRead.then((icons) => {
    for (const id of icons.keys()) void deleteCustomIcon(id);
  });
  if (items.length > 0) {
    const t = getT();
    const first = items[0]?.node;
    recordUndo(
      items.length === 1
        ? t("toast.deletedOne", { title: first?.title || first?.url || "" })
        : t("toast.deletedMany", { count: items.length }),
      async () => {
        const created = new Map<string, string>();
        await restoreDeleted(bookmarks, items, (oldId, newId) => created.set(oldId, newId));
        for (const [oldId, blob] of await iconsRead) {
          const newId = created.get(oldId);
          if (newId) await setCustomIcon(newId, blob, { prepared: true });
        }
      },
    );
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
  const { index } = useBookmarksStore.getState();
  if (target.kind === "into") {
    const moving = ids.filter((id) => node(id)?.parentId !== target.folderId);
    const before = snapshotPositions(index, moving);
    for (const id of moving) await bookmarks.move(id, { parentId: target.folderId });
    await recordMove(before);
    return;
  }
  const before = snapshotPositions(index, ids);
  const parent = node(target.parentId);
  const children = (parent?.children ?? []).map((c: BookmarkNode) => c.id);
  const anchor =
    target.overId === null ? null : anchorFor(children, ids, target.overId, target.side);
  for (const move of planMoves(children, ids, anchor)) {
    await bookmarks.move(move.id, { parentId: target.parentId, index: move.index });
  }
  await recordMove(before);
}

/** "Move to…": appends the nodes to a folder and drops the selection (they leave this view). */
export async function moveNodes(ids: string[], folderId: string) {
  await dropNodes(ids, { kind: "into", folderId });
  useUiStore.getState().clearSelection();
}
