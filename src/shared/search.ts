import type { BookmarkNode } from "#app/platform/types";
import { folderTrail, type NodeIndex } from "#app/shared/tree";

export interface SearchResult {
  node: BookmarkNode;
  /** Folder titles leading to the node, e.g. `["Bookmarks Bar", "Development"]`. */
  trail: string[];
}

function rank(node: BookmarkNode, query: string): number {
  const title = node.title.toLowerCase();
  if (title.startsWith(query)) return 0;
  if (title.split(/[\s\-_./]+/).some((word) => word.startsWith(query))) return 1;
  if (title.includes(query)) return 2;
  return 3;
}

/**
 * Instant search over every bookmark and folder: each whitespace-separated
 * token must occur in the title or URL (case-insensitive). Title-prefix hits
 * rank first, URL-only hits last.
 */
export function searchBookmarks(index: NodeIndex, rawQuery: string, limit = 50): SearchResult[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const tokens = query.split(/\s+/);
  const matches: { node: BookmarkNode; score: number }[] = [];
  for (const node of index.values()) {
    // Skip the invisible root and the top-level folders (Bookmarks Bar, …).
    if (node.parentId === undefined || !index.get(node.parentId)?.parentId) continue;
    const haystack = `${node.title}\n${node.url ?? ""}`.toLowerCase();
    if (tokens.every((token) => haystack.includes(token))) {
      matches.push({ node, score: rank(node, query) });
    }
  }
  matches.sort(
    (a, b) =>
      a.score - b.score ||
      a.node.title.length - b.node.title.length ||
      a.node.title.localeCompare(b.node.title),
  );
  return matches.slice(0, limit).map(({ node }) => ({ node, trail: folderTrail(index, node) }));
}
