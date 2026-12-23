import { createSubtree } from "#app/newtab/state/subtree";
import type { BookmarkNode, BookmarksAdapter } from "#app/platform/types";
import { indexTree, type NodeIndex, topLevelIds } from "#app/shared/tree";

/** A deleted node with its whole subtree and where it used to be. */
export interface DeletedItem {
  node: BookmarkNode;
  parentId: string;
  index: number;
}

/** A node with its parent and raw position there (-1 when the parent does not list it). */
function locate(
  index: NodeIndex,
  id: string,
): { node: BookmarkNode; parent: BookmarkNode; at: number } | null {
  const node = index.get(id);
  const parent = node?.parentId === undefined ? undefined : index.get(node.parentId);
  if (!node || !parent) return null;
  return { node, parent, at: (parent.children ?? []).findIndex((c) => c.id === id) };
}

/** Captures what `removeTree` is about to destroy. Duplicates and nodes inside another listed node are skipped. */
export function snapshotDeleted(index: NodeIndex, ids: string[]): DeletedItem[] {
  const items: DeletedItem[] = [];
  for (const id of topLevelIds(index, ids)) {
    const found = locate(index, id);
    if (!found) continue;
    const { node, parent, at } = found;
    items.push({ node: structuredClone(node), parentId: parent.id, index: Math.max(at, 0) });
  }
  return items;
}

export function deletedNodeIds(items: DeletedItem[]): string[] {
  const out: string[] = [];
  const walk = (node: BookmarkNode) => {
    out.push(node.id);
    for (const child of node.children ?? []) walk(child);
  };
  for (const item of items) walk(item.node);
  return out;
}

/**
 * Recreates deleted subtrees at their old positions (new ids). `onCreated` reports each
 * old id → new id pair so id-keyed data (custom icons) can follow. A parent that no
 * longer exists falls back to the first top-level folder. `restored` (old id → new id)
 * lists what an earlier, failed attempt created: nodes still present are not created again.
 */
export async function restoreDeleted(
  bookmarks: BookmarksAdapter,
  items: DeletedItem[],
  onCreated?: (oldId: string, newId: string) => void,
  restored?: ReadonlyMap<string, string>,
): Promise<void> {
  const tree = await bookmarks.getTree();
  const index = indexTree(tree);
  const fallback = tree[0]?.children?.[0]?.id;
  const lengths = new Map<string, number>();
  const lengthOf = (id: string) => lengths.get(id) ?? index.get(id)?.children?.length ?? 0;

  const existingId = (oldId: string) => {
    const newId = restored?.get(oldId);
    return newId !== undefined && index.has(newId) ? newId : undefined;
  };

  // Ascending positions per parent: each insert lands where the node originally was.
  const ordered = [...items].sort((a, b) => a.index - b.index);
  for (const item of ordered) {
    const parentId = index.has(item.parentId) ? item.parentId : fallback;
    if (parentId === undefined) continue;
    const at = Math.min(item.index, lengthOf(parentId));
    const isNew = existingId(item.node.id) === undefined;
    await createSubtree(bookmarks, item.node, parentId, at, onCreated, existingId);
    if (isNew) lengths.set(parentId, lengthOf(parentId) + 1);
  }
}

/** Where a node sat before a move: parent, index, and the sibling right before it. */
export interface PositionItem {
  id: string;
  parentId: string;
  index: number;
  predecessorId: string | null;
}

export function snapshotPositions(index: NodeIndex, ids: string[]): PositionItem[] {
  const items: PositionItem[] = [];
  for (const id of topLevelIds(index, ids)) {
    const found = locate(index, id);
    if (!found) continue;
    const { parent, at } = found;
    items.push({
      id,
      parentId: parent.id,
      index: Math.max(at, 0),
      predecessorId: at > 0 ? (parent.children?.[at - 1]?.id ?? null) : null,
    });
  }
  return items;
}

/** The subset of `items` that is no longer where it was (parent or position changed). */
export function changedPositions(after: NodeIndex, items: PositionItem[]): PositionItem[] {
  return items.filter((item) => {
    const found = locate(after, item.id);
    return found !== null && (found.parent.id !== item.parentId || found.at !== item.index);
  });
}

/**
 * Moves nodes back. Each one goes right after the sibling that preceded it originally
 * (processed in ascending original order), which restores the exact order even when
 * several moved nodes were neighbours or the move was a reorder inside one folder.
 * Throws when nothing can be moved back because the nodes or their old folders are gone.
 */
export async function restorePositions(
  bookmarks: BookmarksAdapter,
  items: PositionItem[],
): Promise<void> {
  const index = indexTree(await bookmarks.getTree());
  if (!items.some((item) => index.has(item.id) && index.has(item.parentId))) {
    throw new Error("None of the moved bookmarks can be put back");
  }
  const lists = new Map<string, string[]>();
  const listOf = (parentId: string) => {
    let list = lists.get(parentId);
    if (!list) {
      list = (index.get(parentId)?.children ?? []).map((c) => c.id);
      lists.set(parentId, list);
    }
    return list;
  };
  const currentParent = new Map<string, string>();
  for (const item of items) {
    const parentId = index.get(item.id)?.parentId;
    if (parentId !== undefined) currentParent.set(item.id, parentId);
  }

  const ordered = [...items].sort((a, b) => a.index - b.index);
  for (const item of ordered) {
    const from = currentParent.get(item.id);
    if (from === undefined || !index.has(item.parentId)) continue;
    const fromList = listOf(from);
    const at = fromList.indexOf(item.id);
    fromList.splice(at, 1);
    const dest = listOf(item.parentId);
    const after = item.predecessorId === null ? -1 : dest.indexOf(item.predecessorId);
    const target =
      item.predecessorId === null ? 0 : after >= 0 ? after + 1 : Math.min(item.index, dest.length);
    if (from === item.parentId && at === target) {
      fromList.splice(at, 0, item.id);
      continue;
    }
    // `move`'s index counts positions before the node leaves its old place in the same folder.
    const param = from === item.parentId && at < target ? target + 1 : target;
    await bookmarks.move(item.id, { parentId: item.parentId, index: param });
    dest.splice(target, 0, item.id);
    currentParent.set(item.id, item.parentId);
  }
}
