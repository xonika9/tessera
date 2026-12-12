import type { BookmarkNode } from "#app/platform/types";

export type NodeIndex = Map<string, BookmarkNode>;

export function indexTree(tree: BookmarkNode[]): NodeIndex {
  const index: NodeIndex = new Map();
  const walk = (nodes: BookmarkNode[]) => {
    for (const node of nodes) {
      index.set(node.id, node);
      if (node.children) walk(node.children);
    }
  };
  walk(tree);
  return index;
}

export const isFolder = (node: BookmarkNode) => node.url === undefined;
export const isBookmark = (node: BookmarkNode): node is BookmarkNode & { url: string } =>
  node.url !== undefined;

/** Top-level folders under the invisible root (`Bookmarks Bar`, `Other Bookmarks`, …). */
export function getRootFolders(tree: BookmarkNode[]): BookmarkNode[] {
  return (tree[0]?.children ?? []).filter(isFolder);
}

/** Folder ids from the top-level folder down to `id` (inclusive), or `null` if unreachable. */
export function pathToFolder(index: NodeIndex, id: string): string[] | null {
  const path: string[] = [];
  let node = index.get(id);
  while (node) {
    path.unshift(node.id);
    const parent = node.parentId === undefined ? undefined : index.get(node.parentId);
    if (!parent) return null;
    if (parent.parentId === undefined) return path;
    node = parent;
  }
  return null;
}

/**
 * The current path to the deepest folder of a saved `path` that still exists, wherever
 * it lives now (folders may have been moved or deleted since the path was saved).
 */
export function currentPathTo(index: NodeIndex, path: readonly string[]): string[] | null {
  for (let i = path.length - 1; i >= 0; i--) {
    const node = index.get(path[i] ?? "");
    if (node && isFolder(node)) return pathToFolder(index, node.id);
  }
  return null;
}

/** Drops path entries that no longer exist or are no longer nested under their predecessor. */
export function sanitizePath(index: NodeIndex, path: string[]): string[] {
  const valid: string[] = [];
  for (const id of path) {
    const node = index.get(id);
    const parent = valid[valid.length - 1];
    if (!node || !isFolder(node) || (parent !== undefined && node.parentId !== parent)) break;
    valid.push(id);
  }
  return valid;
}

/** True when `candidateId` is `ancestorId` itself or lies anywhere beneath it. */
export function isSelfOrDescendant(index: NodeIndex, ancestorId: string, candidateId: string) {
  let node = index.get(candidateId);
  while (node) {
    if (node.id === ancestorId) return true;
    node = node.parentId === undefined ? undefined : index.get(node.parentId);
  }
  return false;
}

/** Folder titles from the top-level folder down to the node's parent. */
export function folderTrail(index: NodeIndex, node: BookmarkNode): string[] {
  const trail: string[] = [];
  let parent = node.parentId === undefined ? undefined : index.get(node.parentId);
  while (parent && parent.parentId !== undefined) {
    trail.unshift(parent.title);
    parent = index.get(parent.parentId);
  }
  return trail;
}

export interface FolderOption {
  id: string;
  title: string;
  depth: number;
}

/** Every folder in display order with its nesting depth (for folder pickers). */
export function listFolders(tree: BookmarkNode[]): FolderOption[] {
  const out: FolderOption[] = [];
  const walk = (nodes: BookmarkNode[], depth: number) => {
    for (const node of nodes) {
      if (!isFolder(node)) continue;
      out.push({ id: node.id, title: node.title, depth });
      walk(node.children ?? [], depth + 1);
    }
  };
  walk(tree[0]?.children ?? [], 0);
  return out;
}
