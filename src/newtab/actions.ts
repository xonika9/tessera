import { anchorFor, canMoveInto, planMoves } from "#app/newtab/dnd/plan";
import { deleteCustomIcon, readCustomIcons, setCustomIcon } from "#app/newtab/favicon/custom-icons";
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
import { popUndo, pushUndo, rebindUndoIds, type UndoEntry } from "#app/newtab/state/undo-stack";
import { getPlatform } from "#app/platform/index";
import type {
  BookmarkNode,
  BookmarksAdapter,
  OpenManyTarget,
  OpenPlacement,
} from "#app/platform/types";
import type { Translate } from "#app/shared/i18n";
import { displayNodeTitle, indexTree, type NodeIndex, topLevelIds } from "#app/shared/tree";
import { folderHash } from "#app/shared/url";

const node = (id: string) => useBookmarksStore.getState().index.get(id);

const titleOf = (node: BookmarkNode | undefined, t: Translate) =>
  node ? displayNodeTitle(node, t("folder.untitled")) : "";

/** Opening more pages than this at once asks for confirmation first. */
const OPEN_CONFIRM_THRESHOLD = 15;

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

export async function openUrls(urls: string[], target: OpenManyTarget): Promise<void> {
  if (urls.length === 0) return;
  const t = getT();
  let failed: number;
  try {
    failed = await getPlatform().tabs.openMany(urls, target);
  } catch (failure) {
    console.warn("[tessera] couldn't open links:", failure);
    failed = urls.length;
  }
  if (failed > 0) {
    showToast({
      message: t("toast.openManyFailed", { count: failed }),
      durationMs: OPEN_FAILURE_TOAST_MS,
    });
  }
}

/** Like `openUrls`, but asks first when a lot of pages would open at once. */
export function openUrlsConfirmed(urls: string[], target: OpenManyTarget) {
  if (urls.length > OPEN_CONFIRM_THRESHOLD) {
    useUiStore.getState().openDialog({ kind: "open-many", urls, target });
    return;
  }
  void openUrls(urls, target);
}

/** Records an undoable bookmark edit and offers Undo in a toast. */
function recordUndo(message: string, entry: UndoEntry) {
  pushUndo(entry);
  showToast({
    message,
    action: { label: getT()("toast.undo"), run: () => void undoLast() },
  });
}

/**
 * Serializes bookmark mutations (`paste`, `deleteNodes`, `dropNodes`, `moveNodes`) and `undoLast`
 * on a single FIFO queue so overlapping actions never interleave bookmark writes or undo entries.
 * When idle, the operation runs synchronously up to its first `await` so callers (like `paste`)
 * capture current UI state (e.g. clipboard) before returning.
 */
let mutationTail: Promise<void> | null = null;

function enqueueMutation<T>(run: () => Promise<T>): Promise<T> {
  const prev = mutationTail;
  let result: Promise<T>;
  if (prev === null) {
    try {
      result = run();
    } catch (error) {
      result = Promise.reject(error);
    }
  } else {
    result = prev.then(run);
  }
  let tail: Promise<void>;
  const clear = () => {
    if (mutationTail === tail) mutationTail = null;
  };
  tail = result.then(clear, clear);
  mutationTail = tail;
  return result;
}

/** Reads the latest bookmark tree, falling back to the synced store snapshot if reload fails. */
async function currentIndex(bookmarks: BookmarksAdapter): Promise<NodeIndex> {
  try {
    return indexTree(await bookmarks.getTree());
  } catch {
    return useBookmarksStore.getState().index;
  }
}

async function runUndoLast(): Promise<boolean> {
  const entry = popUndo();
  if (!entry) return false;
  const t = getT();
  dismissToast();
  try {
    const notice = await entry.run();
    showToast({ message: notice ?? t("toast.undone") });
  } catch (failure) {
    console.warn("[tessera] undo failed:", failure);
    if (entry.resumable) {
      // The entry holds the only copy of what was deleted: keep it for another attempt.
      pushUndo(entry);
      showToast({
        message: t("toast.undoIncomplete"),
        action: { label: t("toast.undo"), run: () => void undoLast() },
      });
    } else {
      showToast({ message: t("toast.undoFailed") });
    }
  }
  return true;
}

/** Reverts the most recent recorded edit (`⌘Z` / `Ctrl+Z` and the toast's Undo button). */
export function undoLast(): Promise<boolean> {
  return enqueueMutation(runUndoLast);
}

const rebound = (ids: ReadonlyMap<string, string>, id: string) => ids.get(id) ?? id;

/** Undo for a rename/URL edit. */
export function recordEdit(id: string, previous: { title: string; url?: string }, title: string) {
  let bookmarkId = id;
  recordUndo(getT()("toast.edited", { title }), {
    run: async () => {
      await getPlatform().bookmarks.update(bookmarkId, {
        title: previous.title,
        url: previous.url,
      });
      return undefined;
    },
    rebind: (ids) => {
      bookmarkId = rebound(ids, bookmarkId);
    },
  });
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
  let moved = after ? changedPositions(after, before) : before;
  if (moved.length === 0) return;
  const t = getT();
  const first = (after ?? useBookmarksStore.getState().index).get(moved[0]?.id ?? "");
  recordUndo(
    moved.length === 1
      ? t("toast.movedOne", { title: titleOf(first, t) })
      : t("toast.movedMany", { count: moved.length }),
    {
      run: async () => {
        await restorePositions(bookmarks, moved);
        return undefined;
      },
      rebind: (ids) => {
        moved = moved.map((item) => ({
          ...item,
          id: rebound(ids, item.id),
          parentId: rebound(ids, item.parentId),
          predecessorId: item.predecessorId === null ? null : rebound(ids, item.predecessorId),
        }));
      },
    },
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

/** Applies `moves` and offers Undo for the nodes in `ids` that really changed place. */
async function moveWithUndo(
  index: NodeIndex,
  ids: string[],
  moves: Parameters<typeof applyMoves>[0],
): Promise<Set<string>> {
  const before = snapshotPositions(index, ids);
  const moved = await applyMoves(moves);
  await recordMove(before.filter((item) => moved.has(item.id)));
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

/**
 * Removes pasted copies on Undo, skipping copies that are already gone. A copy that now holds
 * bookmarks the paste did not create is kept whole; returns how many were kept.
 */
async function removePastedCopies(
  bookmarks: BookmarksAdapter,
  copies: PastedCopies,
): Promise<number> {
  const present = indexTree(await bookmarks.getTree());
  const kept = new Set<string>();
  for (const [id, copiedIds] of copies) {
    const copy = present.get(id);
    if (!copy) continue;
    const pastedIds = new Set(copiedIds.values());
    const currentIds = [...indexTree([copy]).keys()];
    if (!currentIds.every((currentId) => pastedIds.has(currentId))) {
      kept.add(id);
      continue;
    }
    try {
      await bookmarks.removeTree(id);
      await Promise.all(
        currentIds.map((currentId) =>
          deleteCustomIcon(currentId).catch((failure) => {
            console.warn("[tessera] deleting a custom icon failed:", failure);
          }),
        ),
      );
    } catch (failure) {
      console.warn("[tessera] undo remove failed:", failure);
    }
  }
  const remaining = indexTree(await bookmarks.getTree());
  if ([...copies.keys()].some((id) => remaining.has(id) && !kept.has(id))) {
    throw new Error("Some pasted copies could not be removed");
  }
  return kept.size;
}

/** Root id of each pasted copy → old id → new id for everything in that copy. */
type PastedCopies = ReadonlyMap<string, ReadonlyMap<string, string>>;

async function runPaste(parentId: string, afterId?: string) {
  const { clipboard, setClipboard } = useUiStore.getState();
  if (!clipboard) return;
  const { bookmarks } = getPlatform();
  const index = await currentIndex(bookmarks);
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
    // `ok` with nothing moved is a paste into the same position: it still ends the Cut.
    if (ok || moved.size > 0) {
      const remaining = ok ? [] : ids.filter((id) => !moved.has(id));
      // A Copy or Cut made while the moves were running is newer: leave it alone.
      if (useUiStore.getState().clipboard === clipboard) {
        setClipboard(remaining.length > 0 ? { ...clipboard, ids: remaining } : null);
      }
      await recordMove(before.filter((item) => moved.has(item.id)));
    }
    return;
  }
  if (copies.size > 0) {
    const t = getT();
    const source = index.get(ids[0] ?? "");
    let pasted: PastedCopies = copies;
    recordUndo(
      copies.size === 1
        ? t("toast.pastedOne", { title: titleOf(source, t) })
        : t("toast.pastedMany", { count: copies.size }),
      {
        run: async () => {
          const kept = await removePastedCopies(bookmarks, pasted);
          return kept > 0 ? getT()("toast.pasteKept", { count: kept }) : undefined;
        },
        rebind: (ids) => {
          pasted = new Map(
            [...pasted].map(([id, copiedIds]) => [
              rebound(ids, id),
              new Map([...copiedIds].map(([oldId, newId]) => [oldId, rebound(ids, newId)])),
            ]),
          );
        },
      },
    );
    const sourceIds = [...new Set([...copies.values()].flatMap((map) => [...map.keys()]))];
    const icons = await readCustomIcons(sourceIds);
    const copiedPairs = [...copies.values()].flatMap((map) => [...map]);
    await Promise.all(
      copiedPairs.map(async ([oldId, newId]) => {
        const blob = icons.get(oldId);
        if (!blob) return;
        await setCustomIcon(newId, blob, { prepared: true }).catch((failure) => {
          console.warn("[tessera] copy icon failed:", failure);
        });
      }),
    );
  }
}

export function paste(parentId: string, afterId?: string): Promise<void> {
  return enqueueMutation(() => runPaste(parentId, afterId));
}

async function runDeleteNodes(ids: string[]) {
  const { bookmarks } = getPlatform();
  const index = await currentIndex(bookmarks);
  const roots = snapshotDeleted(index, ids);
  if (roots.length === 0) return;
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
      if (deletedIds.has(id)) {
        void deleteCustomIcon(id).catch((failure) => {
          console.warn("[tessera] deleting a custom icon failed:", failure);
        });
      }
    }
  });
  if (deleted.length > 0) {
    const t = getT();
    const first = deleted[0]?.node;
    let items = deleted;
    /** Old id → new id of everything recreated so far, across retries of a failed undo. */
    let created = new Map<string, string>();
    recordUndo(
      failed
        ? t("toast.deletedPartial", { count: deleted.length })
        : deleted.length === 1
          ? t("toast.deletedOne", { title: titleOf(first, t) })
          : t("toast.deletedMany", { count: deleted.length }),
      {
        resumable: true,
        rebind: (ids) => {
          items = items.map((item) => ({ ...item, parentId: rebound(ids, item.parentId) }));
          created = new Map([...created].map(([oldId, newId]) => [oldId, rebound(ids, newId)]));
        },
        run: async () => {
          try {
            await restoreDeleted(
              bookmarks,
              items,
              (oldId, newId) => created.set(oldId, newId),
              created,
            );
          } finally {
            rebindUndoIds(created);
          }
          for (const [oldId, blob] of await iconsRead) {
            const newId = created.get(oldId);
            if (!newId) continue;
            await setCustomIcon(newId, blob, { prepared: true }).catch((failure) => {
              console.warn("[tessera] restore icon failed:", failure);
            });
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
          return undefined;
        },
      },
    );
  } else if (failed) {
    showToast({ message: getT()("toast.deleteFailed") });
  }
  const ui = useUiStore.getState();
  if (deletedIds.size > 0) {
    const remaining = ui.selection.ids.filter((id) => !deletedIds.has(id));
    if (remaining.length === 0) ui.clearSelection();
    else if (remaining.length !== ui.selection.ids.length) ui.select(remaining);
  }
  if (ui.clipboard) {
    const rest = ui.clipboard.ids.filter((id) => !deletedIds.has(id));
    ui.setClipboard(rest.length > 0 ? { ...ui.clipboard, ids: rest } : null);
  }
}

export function deleteNodes(ids: string[]): Promise<void> {
  return enqueueMutation(() => runDeleteNodes(ids));
}

export type DropTarget =
  | { kind: "into"; folderId: string }
  | { kind: "reorder"; parentId: string; overId: string | null; side: "before" | "after" };

export function isValidDrop(ids: string[], target: DropTarget): boolean {
  const { index } = useBookmarksStore.getState();
  const folderId = target.kind === "into" ? target.folderId : target.parentId;
  return canMoveInto(index, topLevelIds(index, ids), folderId);
}

async function performDrop(ids: string[], target: DropTarget): Promise<Set<string>> {
  const index = await currentIndex(getPlatform().bookmarks);
  const folderId = target.kind === "into" ? target.folderId : target.parentId;
  const selected = topLevelIds(index, ids);
  if (selected.length === 0 || !canMoveInto(index, selected, folderId)) return new Set();
  if (target.kind === "into") {
    const moving = selected.filter((id) => index.get(id)?.parentId !== target.folderId);
    return moveWithUndo(
      index,
      moving,
      moving.map((id) => ({ id, destination: { parentId: target.folderId } })),
    );
  }
  const parent = index.get(target.parentId);
  const children = (parent?.children ?? []).map((c: BookmarkNode) => c.id);
  const anchor =
    target.overId === null ? null : anchorFor(children, selected, target.overId, target.side);
  const moves = planMoves(children, selected, anchor).map((move) => ({
    id: move.id,
    destination: { parentId: target.parentId, index: move.index },
  }));
  return moveWithUndo(index, selected, moves);
}

/** Moves dragged nodes into a folder (appended) or to a slot next to another tile. */
export function dropNodes(ids: string[], target: DropTarget): Promise<void> {
  return enqueueMutation(async () => {
    await performDrop(ids, target);
  });
}

async function runMoveNodes(ids: string[], folderId: string) {
  const moved = await performDrop(ids, { kind: "into", folderId });
  if (moved.size === 0) return;
  const ui = useUiStore.getState();
  const remaining = ui.selection.ids.filter((id) => !moved.has(id));
  if (remaining.length === 0) ui.clearSelection();
  else if (remaining.length !== ui.selection.ids.length) ui.select(remaining);
}

/** "Move to…": appends the nodes to a folder and drops the moved ids from the selection. */
export function moveNodes(ids: string[], folderId: string): Promise<void> {
  return enqueueMutation(() => runMoveNodes(ids, folderId));
}
