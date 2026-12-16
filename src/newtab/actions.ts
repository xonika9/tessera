import { anchorFor, canMoveInto, planMoves } from "#app/newtab/dnd/plan";
import { deleteCustomIcon, setCustomIcon } from "#app/newtab/favicon/custom-icons";
import { getT } from "#app/newtab/i18n";
import {
  changedPositions,
  type DeletedItem,
  deletedNodeIds,
  type PositionItem,
  restoreDeleted,
  restorePositions,
  snapshotDeleted,
  snapshotPositions,
} from "#app/newtab/state/bookmark-history";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { pasteClipboard } from "#app/newtab/state/clipboard";
import { useConfigStore } from "#app/newtab/state/config-store";
import { dismissToast, showToast } from "#app/newtab/state/toast-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import { popUndo, pushUndo, rebindUndoIds } from "#app/newtab/state/undo-stack";
import { getPlatform } from "#app/platform/index";
import type { BookmarkNode, BookmarksAdapter, OpenPlacement } from "#app/platform/types";
import type { Translate } from "#app/shared/i18n";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { displayFolderTitle, indexTree, type NodeIndex, topLevelIds } from "#app/shared/tree";
import { folderHash } from "#app/shared/url";

const node = (id: string) => useBookmarksStore.getState().index.get(id);

function displayNodeTitle(node: BookmarkNode | undefined, t: Translate): string {
  if (!node) return "";
  if (node.url === undefined) return displayFolderTitle(node.title, t("folder.untitled"));
  return node.title || node.url;
}

/** Opening more pages than this at once asks for confirmation first. */
export const OPEN_CONFIRM_THRESHOLD = 15;

/**
 * URLs of the given bookmarks plus every bookmark inside the given folders (nested too).
 * Each bookmark node is visited once, so a selected descendant of a selected folder is not
 * duplicated; distinct bookmarks that share a URL are kept.
 */
export function collectUrls(ids: string[]): string[] {
  const urls: string[] = [];
  const visited = new Set<string>();
  const walk = (n: BookmarkNode) => {
    if (visited.has(n.id)) return;
    visited.add(n.id);
    if (n.url !== undefined) urls.push(n.url);
    else for (const child of n.children ?? []) walk(child);
  };
  for (const id of ids) {
    const n = node(id);
    if (n) walk(n);
  }
  return urls;
}

const OPEN_FAILURE_TOAST_MS = 5000;

/** Opens one link and shows a localized notice if the browser refuses it. */
export async function openUrl(url: string, placement: OpenPlacement = "current"): Promise<void> {
  try {
    await getPlatform().tabs.open(url, placement);
  } catch (failure) {
    console.warn("[tessera] couldn't open link:", failure);
    showToast({ message: getT()("toast.openFailed"), durationMs: OPEN_FAILURE_TOAST_MS });
  }
}

export async function openUrls(
  urls: string[],
  target: "tab" | "window" | "incognito",
): Promise<void> {
  if (urls.length === 0) return;
  const t = getT();
  try {
    const failed = await getPlatform().tabs.openMany(urls, target);
    if (failed > 0) {
      showToast({
        message: t("toast.openManyFailed", { count: failed }),
        durationMs: OPEN_FAILURE_TOAST_MS,
      });
    }
  } catch (failure) {
    console.warn("[tessera] couldn't open links:", failure);
    showToast({
      message: t("toast.openManyFailed", { count: urls.length }),
      durationMs: OPEN_FAILURE_TOAST_MS,
    });
  }
}

/** Like `openUrls`, but asks first when a lot of pages would open at once. */
export function openUrlsConfirmed(urls: string[], target: "tab" | "window" | "incognito") {
  if (urls.length > OPEN_CONFIRM_THRESHOLD) {
    useUiStore.getState().openDialog({ kind: "open-many", urls, target });
    return;
  }
  void openUrls(urls, target);
}

/** Records an undoable bookmark edit and offers Undo in a toast. */
export function recordUndo(
  message: string,
  run: () => Promise<void>,
  rebind?: (ids: ReadonlyMap<string, string>) => void,
) {
  pushUndo(rebind ? { run, rebind } : { run });
  showToast({
    message,
    action: { label: getT()("toast.undo"), run: () => void undoLast() },
  });
}

/** Serializes undos so a rapid second one waits for the first bookmark write to finish. */
let undoTail: Promise<unknown> = Promise.resolve();

async function runUndoLast(): Promise<boolean> {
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

/** Reverts the most recent recorded edit (`⌘Z` / `Ctrl+Z` and the toast's Undo button). */
export function undoLast(): Promise<boolean> {
  const result = undoTail.then(runUndoLast);
  undoTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/** Undo for a rename/URL edit. */
export function recordEdit(id: string, previous: { title: string; url?: string }, title: string) {
  let bookmarkId = id;
  recordUndo(
    getT()("toast.edited", { title }),
    async () => {
      await getPlatform().bookmarks.update(bookmarkId, {
        title: previous.title,
        url: previous.url,
      });
    },
    (ids) => {
      bookmarkId = ids.get(bookmarkId) ?? bookmarkId;
    },
  );
}

/** After a move, offers Undo if anything actually changed place. */
async function recordMove(before: PositionItem[]) {
  if (before.length === 0) return;
  const { bookmarks } = getPlatform();
  let after: NodeIndex | null = null;
  try {
    after = indexTree(await bookmarks.getTree());
  } catch (failure) {
    // The moves themselves succeeded; keep them undoable even if this check can't reload.
    console.warn("[tessera] post-move reload failed:", failure);
  }
  const moved = after ? changedPositions(after, before) : before;
  if (moved.length === 0) return;
  const t = getT();
  const first = (after ?? useBookmarksStore.getState().index).get(moved[0]?.id ?? "");
  recordUndo(
    moved.length === 1
      ? t("toast.movedOne", { title: displayNodeTitle(first, t) })
      : t("toast.movedMany", { count: moved.length }),
    () => restorePositions(bookmarks, moved),
  );
}

/** Runs moves in order until one fails; returns the ids whose move completed. */
async function applyMoves(
  moves: { id: string; destination: { parentId?: string; index?: number } }[],
): Promise<Set<string>> {
  const { bookmarks } = getPlatform();
  const moved = new Set<string>();
  for (const move of moves) {
    try {
      await bookmarks.move(move.id, move.destination);
      moved.add(move.id);
    } catch (failure) {
      console.warn("[tessera] move failed:", failure);
      break;
    }
  }
  return moved;
}

/** This New Tab page showing `folderId` (used by "Open in new tab/window" on folders). */
export function folderPageUrl(folderId: string): string {
  const url = new URL(window.location.href);
  url.hash = folderHash(folderId);
  return url.toString();
}

export function openBookmarkManager() {
  void openUrl("chrome://bookmarks/");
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
  const { index } = useBookmarksStore.getState();
  const selected = topLevelIds(index, ids);
  if (selected.length === 0) return;
  useUiStore.getState().setClipboard({ mode, ids: selected });
  // Called synchronously from the click / key press so the browser still sees the user gesture.
  if (mode === "copy") void copyLinks(selected);
}

/** Removes pasted copies on Undo, skipping copies that are already gone. */
async function removePastedCopies(
  bookmarks: BookmarksAdapter,
  copies: ReadonlyMap<string, ReadonlyMap<string, string>>,
) {
  const present = indexTree(await bookmarks.getTree());
  for (const [id, copiedIds] of copies) {
    if (!present.has(id)) continue;
    try {
      await bookmarks.removeTree(id);
      for (const newId of copiedIds.values()) await deleteCustomIcon(newId);
    } catch (failure) {
      console.warn("[tessera] undo remove failed:", failure);
    }
  }
  const remaining = indexTree(await bookmarks.getTree());
  if ([...copies.keys()].some((id) => remaining.has(id))) {
    throw new Error("Some pasted copies could not be removed");
  }
}

export async function paste(parentId: string, afterId?: string) {
  const { clipboard, setClipboard } = useUiStore.getState();
  if (!clipboard) return;
  const { bookmarks } = getPlatform();
  const { index } = useBookmarksStore.getState();
  const ids = topLevelIds(index, clipboard.ids);
  if (ids.length === 0) return;
  const before = clipboard.mode === "cut" ? snapshotPositions(index, ids) : [];
  const copies = new Map<string, ReadonlyMap<string, string>>();
  const movedIds: string[] = [];
  let ok = false;
  try {
    ok = await pasteClipboard(
      bookmarks,
      index,
      { ...clipboard, ids },
      { parentId, afterId },
      (id, copiedIds) => copies.set(id, copiedIds),
      (id) => movedIds.push(id),
    );
  } catch (failure) {
    console.warn("[tessera] paste failed:", failure);
  }
  if (clipboard.mode === "cut") {
    const moved = new Set(movedIds);
    const undoable = before.filter((item) => moved.has(item.id));
    if (ok) {
      setClipboard(null);
      await recordMove(undoable);
    } else if (movedIds.length > 0) {
      const remaining = ids.filter((id) => !moved.has(id));
      setClipboard(remaining.length > 0 ? { ...clipboard, ids: remaining } : null);
      await recordMove(undoable);
    }
    return;
  }
  if (copies.size > 0) {
    const t = getT();
    const source = index.get(ids[0] ?? "");
    recordUndo(
      copies.size === 1
        ? t("toast.pastedOne", { title: displayNodeTitle(source, t) })
        : t("toast.pastedMany", { count: copies.size }),
      () => removePastedCopies(bookmarks, copies),
    );
    const sourceIds = [...new Set([...copies.values()].flatMap((map) => [...map.keys()]))];
    const icons = await readCustomIcons(sourceIds);
    for (const copiedIds of copies.values()) {
      for (const [oldId, newId] of copiedIds) {
        const blob = icons.get(oldId);
        if (blob) {
          await setCustomIcon(newId, blob, { prepared: true }).catch((failure) => {
            console.warn("[tessera] copy icon failed:", failure);
          });
        }
      }
    }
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
  const roots = snapshotDeleted(useBookmarksStore.getState().index, ids);
  // Read before the delete starts; Undo is registered right after the delete, without waiting.
  const iconsRead = readCustomIcons(deletedNodeIds(roots));
  const deleted: DeletedItem[] = [];
  let failed = false;
  for (const item of roots) {
    try {
      await bookmarks.removeTree(item.node.id);
      deleted.push(item);
    } catch (failure) {
      failed = true;
      console.warn("[tessera] delete failed:", failure);
      break;
    }
  }
  const deletedIds = new Set(deletedNodeIds(deleted));
  void iconsRead.then((icons) => {
    for (const id of icons.keys()) {
      if (deletedIds.has(id)) void deleteCustomIcon(id);
    }
  });
  if (deleted.length > 0) {
    const t = getT();
    const first = deleted[0]?.node;
    recordUndo(
      failed
        ? t("toast.deletedPartial", { count: deleted.length })
        : deleted.length === 1
          ? t("toast.deletedOne", { title: displayNodeTitle(first, t) })
          : t("toast.deletedMany", { count: deleted.length }),
      async () => {
        const created = new Map<string, string>();
        await restoreDeleted(bookmarks, deleted, (oldId, newId) => created.set(oldId, newId));
        rebindUndoIds(created);
        for (const [oldId, blob] of await iconsRead) {
          const newId = created.get(oldId);
          if (newId) await setCustomIcon(newId, blob, { prepared: true });
        }
        const current = useConfigStore.getState().config;
        if (created.has(current.dock.folderId) || created.has(current.popup.folderId)) {
          try {
            await useConfigStore.getState().patchConfig((config) => {
              const dockFolderId = created.get(config.dock.folderId);
              const popupFolderId = created.get(config.popup.folderId);
              if (dockFolderId === undefined && popupFolderId === undefined) return config;
              return {
                ...config,
                dock:
                  dockFolderId === undefined
                    ? config.dock
                    : { ...config.dock, folderId: dockFolderId },
                popup:
                  popupFolderId === undefined
                    ? config.popup
                    : { ...config.popup, folderId: popupFolderId },
              };
            });
          } catch (failure) {
            console.warn("[tessera] rebind folders after undo failed:", failure);
          }
        }
      },
    );
  } else if (failed) {
    showToast({ message: getT()("toast.deleteFailed") });
  }
  const ui = useUiStore.getState();
  ui.clearSelection();
  if (ui.clipboard) {
    const rest = ui.clipboard.ids.filter((id) => !deletedIds.has(id));
    ui.setClipboard(rest.length > 0 ? { ...ui.clipboard, ids: rest } : null);
  }
}

export type DropTarget =
  | { kind: "into"; folderId: string }
  | { kind: "reorder"; parentId: string; overId: string | null; side: "before" | "after" };

export function isValidDrop(ids: string[], target: DropTarget): boolean {
  const { index } = useBookmarksStore.getState();
  const folderId = target.kind === "into" ? target.folderId : target.parentId;
  return canMoveInto(index, topLevelIds(index, ids), folderId);
}

/** Moves dragged nodes into a folder (appended) or to a slot next to another tile. */
export async function dropNodes(ids: string[], target: DropTarget) {
  if (!isValidDrop(ids, target)) return;
  const { index } = useBookmarksStore.getState();
  const selected = topLevelIds(index, ids);
  if (target.kind === "into") {
    const moving = selected.filter((id) => node(id)?.parentId !== target.folderId);
    const before = snapshotPositions(index, moving);
    const moved = await applyMoves(
      moving.map((id) => ({ id, destination: { parentId: target.folderId } })),
    );
    await recordMove(before.filter((item) => moved.has(item.id)));
    return;
  }
  const before = snapshotPositions(index, selected);
  const parent = node(target.parentId);
  const children = (parent?.children ?? []).map((c: BookmarkNode) => c.id);
  const anchor =
    target.overId === null ? null : anchorFor(children, selected, target.overId, target.side);
  const moves = planMoves(children, selected, anchor).map((move) => ({
    id: move.id,
    destination: { parentId: target.parentId, index: move.index },
  }));
  const moved = await applyMoves(moves);
  await recordMove(before.filter((item) => moved.has(item.id)));
}

/** "Move to…": appends the nodes to a folder and drops the selection (they leave this view). */
export async function moveNodes(ids: string[], folderId: string) {
  await dropNodes(ids, { kind: "into", folderId });
  useUiStore.getState().clearSelection();
}
