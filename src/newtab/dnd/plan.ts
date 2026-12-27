import { isFolder, isSelfOrDescendant, type NodeIndex } from "#app/shared/tree";

export interface PlannedMove {
  id: string;
  /** Index with `chrome.bookmarks.move` semantics (position before removal). */
  index: number;
}

/**
 * The first child at or after the drop slot that is not being moved; moved
 * items are inserted right before it (or appended when `null`).
 */
export function anchorFor(
  children: string[],
  movingIds: string[],
  overId: string,
  side: "before" | "after",
): string | null {
  const at = children.indexOf(overId);
  if (at < 0) return null;
  const moving = new Set(movingIds);
  for (let i = side === "before" ? at : at + 1; i < children.length; i++) {
    const id = children[i] as string;
    if (!moving.has(id)) return id;
  }
  return null;
}

/**
 * Sequential `move` calls that place `movingIds` (in order) right before
 * `anchorId` in the destination list. Returns `[]` when nothing would change.
 */
export function planMoves(
  destChildren: string[],
  movingIds: string[],
  anchorId: string | null,
): PlannedMove[] {
  const list = [...destChildren];
  const moves: PlannedMove[] = [];
  for (const id of movingIds) {
    const anchorPos = anchorId === null ? list.length : list.indexOf(anchorId);
    moves.push({ id, index: anchorPos });
    const current = list.indexOf(id);
    if (current >= 0) list.splice(current, 1);
    const insertAt = anchorId === null ? list.length : list.indexOf(anchorId);
    list.splice(insertAt, 0, id);
  }
  const unchanged =
    movingIds.every((id) => destChildren.includes(id)) &&
    list.every((id, i) => destChildren[i] === id);
  return unchanged ? [] : moves;
}

/** A folder can't receive itself or one of its ancestors. */
export function canMoveInto(index: NodeIndex, movingIds: string[], folderId: string): boolean {
  const folder = index.get(folderId);
  if (!folder || !isFolder(folder)) return false;
  return movingIds.every((id) => !isSelfOrDescendant(index, id, folderId));
}

/**
 * Orders selected ids for a drop: nodes from the same parent keep their order there,
 * while different parents keep the order in which their groups were first picked.
 * Produces a strict total order even when the selection spans the grid and the dock.
 */
export function orderIds(index: NodeIndex, ids: readonly string[]): string[] {
  const groups = new Map<string, string[]>();
  const pickedAt = new Map<string, number>();
  ids.forEach((id, position) => {
    const parentId = index.get(id)?.parentId ?? "";
    const group = groups.get(parentId);
    if (group) group.push(id);
    else {
      groups.set(parentId, [id]);
      pickedAt.set(parentId, position);
    }
  });
  return [...groups.entries()]
    .sort(([a], [b]) => (pickedAt.get(a) ?? 0) - (pickedAt.get(b) ?? 0))
    .flatMap(([, group]) =>
      group.sort((a, b) => {
        const byIndex = (index.get(a)?.index ?? 0) - (index.get(b)?.index ?? 0);
        return byIndex !== 0 ? byIndex : ids.indexOf(a) - ids.indexOf(b);
      }),
    );
}
