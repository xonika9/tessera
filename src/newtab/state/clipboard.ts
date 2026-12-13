import { anchorFor, canMoveInto, planMoves } from "#app/newtab/dnd/plan";
import type { BookmarkNode, BookmarksAdapter } from "#app/platform/types";
import { isFolder, type NodeIndex } from "#app/shared/tree";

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
  index?: number,
): Promise<string> {
  const created = await bookmarks.create({ parentId, index, title: node.title, url: node.url });
  if (node.url === undefined) {
    for (const child of node.children ?? []) await copyNode(bookmarks, child, created.id);
  }
  return created.id;
}

/**
 * Applies the clipboard at `target`: Cut moves the nodes (rejecting a folder
 * pasted into itself), Copy duplicates them recursively (`onCopied` receives the id
 * of each new top-level copy). Returns `false` when nothing was pasted.
 */
export async function pasteClipboard(
  bookmarks: BookmarksAdapter,
  index: NodeIndex,
  clipboard: ClipboardState,
  target: PasteTarget,
  onCopied?: (id: string) => void,
): Promise<boolean> {
  const parent = index.get(target.parentId);
  if (!parent || !isFolder(parent)) return false;
  const nodes = clipboard.ids
    .map((id) => index.get(id))
    .filter((n): n is BookmarkNode => n !== undefined);
  if (nodes.length === 0) return false;
  const children = (parent.children ?? []).map((c) => c.id);
  const ids = nodes.map((n) => n.id);

  if (clipboard.mode === "cut") {
    if (!canMoveInto(index, ids, parent.id)) return false;
    const anchor = target.afterId ? anchorFor(children, ids, target.afterId, "after") : null;
    for (const move of planMoves(children, ids, anchor)) {
      await bookmarks.move(move.id, { parentId: parent.id, index: move.index });
    }
    return true;
  }

  let insertAt = target.afterId ? children.indexOf(target.afterId) + 1 : children.length;
  if (insertAt <= 0) insertAt = children.length;
  for (const node of nodes) {
    const copyId = await copyNode(bookmarks, node, parent.id, insertAt);
    onCopied?.(copyId);
    insertAt += 1;
  }
  return true;
}
