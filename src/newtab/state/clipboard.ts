import { anchorFor, canMoveInto, planMoves } from "#app/newtab/dnd/plan";
import type { BookmarkNode, BookmarksAdapter } from "#app/platform/types";
import { isFolder, type NodeIndex, topLevelIds } from "#app/shared/tree";

export interface ClipboardState {
  mode: "cut" | "copy";
  ids: string[];
}

export interface PasteTarget {
  parentId: string;
  /** Paste right after this child; omitted → append to the end. */
  afterId?: string;
}

async function copyNode(
  bookmarks: BookmarksAdapter,
  node: BookmarkNode,
  parentId: string,
  index: number | undefined,
  copiedIds: Map<string, string>,
  onRootCreated?: (id: string, copiedIds: ReadonlyMap<string, string>) => void,
): Promise<void> {
  const created = await bookmarks.create({ parentId, index, title: node.title, url: node.url });
  copiedIds.set(node.id, created.id);
  onRootCreated?.(created.id, copiedIds);
  if (node.url === undefined) {
    for (const child of node.children ?? []) {
      await copyNode(bookmarks, child, created.id, undefined, copiedIds);
    }
  }
}

/**
 * Applies the clipboard at `target`: Cut moves the nodes (rejecting a folder
 * pasted into itself), Copy duplicates them recursively (`onCopied` receives the id
 * of each new top-level copy as soon as it is created and the old→new id map of its
 * subtree, so partial copies can be undone and custom icons copied).
 * Returns `false` when nothing was pasted.
 * `onMoved` receives each Cut id right after its move succeeds, so a failure
 * mid-way can still be accounted for.
 */
export async function pasteClipboard(
  bookmarks: BookmarksAdapter,
  index: NodeIndex,
  clipboard: ClipboardState,
  target: PasteTarget,
  onCopied?: (id: string, copiedIds: ReadonlyMap<string, string>) => void,
  onMoved?: (id: string) => void,
): Promise<boolean> {
  const parent = index.get(target.parentId);
  if (!parent || !isFolder(parent)) return false;
  const ids = topLevelIds(index, clipboard.ids);
  const nodes = ids.map((id) => index.get(id)).filter((n): n is BookmarkNode => n !== undefined);
  if (nodes.length === 0) return false;
  const children = (parent.children ?? []).map((c) => c.id);

  if (clipboard.mode === "cut") {
    if (!canMoveInto(index, ids, parent.id)) return false;
    const anchor = target.afterId ? anchorFor(children, ids, target.afterId, "after") : null;
    for (const move of planMoves(children, ids, anchor)) {
      await bookmarks.move(move.id, { parentId: parent.id, index: move.index });
      onMoved?.(move.id);
    }
    return true;
  }

  let insertAt = target.afterId ? children.indexOf(target.afterId) + 1 : children.length;
  if (insertAt <= 0) insertAt = children.length;
  for (const node of nodes) {
    const copiedIds = new Map<string, string>();
    await copyNode(bookmarks, node, parent.id, insertAt, copiedIds, onCopied);
    insertAt += 1;
  }
  return true;
}
