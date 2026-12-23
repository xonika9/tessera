import type { BookmarkNode, BookmarksAdapter } from "#app/platform/types";

/**
 * Recreates `node` with everything inside it under `parentId` (new ids). `onCreated` gets each
 * old id → new id pair right after that node is created, so a parent is always reported before
 * its children and a failure mid-way leaves everything created so far accounted for.
 * `existingId` names the copy an earlier, failed attempt already made of a node: it is kept,
 * and only what is missing inside it is created.
 */
export async function createSubtree(
  bookmarks: BookmarksAdapter,
  node: BookmarkNode,
  parentId: string,
  index: number | undefined,
  onCreated?: (oldId: string, newId: string) => void,
  existingId?: (oldId: string) => string | undefined,
): Promise<void> {
  let id = existingId?.(node.id);
  if (id === undefined) {
    id = (await bookmarks.create({ parentId, index, title: node.title, url: node.url })).id;
    onCreated?.(node.id, id);
  }
  if (node.url !== undefined) return;
  for (const child of node.children ?? []) {
    await createSubtree(bookmarks, child, id, undefined, onCreated, existingId);
  }
}
