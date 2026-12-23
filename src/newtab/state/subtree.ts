import type { BookmarkNode, BookmarksAdapter } from "#app/platform/types";

/**
 * Recreates `node` with everything inside it under `parentId` (new ids). `onCreated` gets each
 * old id → new id pair right after that node is created, so a parent is always reported before
 * its children and a failure mid-way leaves everything created so far accounted for.
 */
export async function createSubtree(
  bookmarks: BookmarksAdapter,
  node: BookmarkNode,
  parentId: string,
  index: number | undefined,
  onCreated?: (oldId: string, newId: string) => void,
): Promise<void> {
  const created = await bookmarks.create({ parentId, index, title: node.title, url: node.url });
  onCreated?.(node.id, created.id);
  if (node.url !== undefined) return;
  for (const child of node.children ?? []) {
    await createSubtree(bookmarks, child, created.id, undefined, onCreated);
  }
}
