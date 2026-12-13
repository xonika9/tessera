import type { BookmarkNode } from "#app/platform/types";
import { folderTrail, type NodeIndex } from "#app/shared/tree";

export interface HighlightPart {
  text: string;
  match: boolean;
}

/**
 * Splits `text` into plain and matching parts for the whitespace-separated tokens of `query`
 * (case-insensitive). Overlapping and touching matches merge into one part.
 */
export function highlightParts(text: string, query: string): HighlightPart[] {
  const tokens = [...new Set(query.trim().toLowerCase().split(/\s+/).filter(Boolean))];
  const lower = text.toLowerCase();
  // `toLowerCase` can change the length of exotic characters; then offsets no longer line up.
  if (tokens.length === 0 || lower.length !== text.length) return [{ text, match: false }];
  const ranges: [number, number][] = [];
  for (const token of tokens) {
    for (let at = lower.indexOf(token); at !== -1; at = lower.indexOf(token, at + token.length)) {
      ranges.push([at, at + token.length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  const parts: HighlightPart[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) parts.push({ text: text.slice(cursor, start), match: false });
    parts.push({ text: text.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), match: false });
  return parts.length > 0 ? parts : [{ text, match: false }];
}

/**
 * Folder path shown beside a result. The browser's main folder (the first top-level one,
 * `Bookmarks Bar`) holds most bookmarks, so its name is dropped as noise: a bookmark that sits
 * directly in it shows no path, one in `Bookmarks Bar › Dev` shows `Dev`.
 */
export function resultPath(trail: readonly string[], mainFolderTitle: string | undefined) {
  const [first, ...rest] = trail;
  return first !== undefined && first === mainFolderTitle ? rest : [...trail];
}

/** Results for known node ids (recently opened bookmarks), skipping ones that no longer exist. */
export function resultsForIds(index: NodeIndex, ids: readonly string[]): SearchResult[] {
  const results: SearchResult[] = [];
  for (const id of ids) {
    const node = index.get(id);
    if (node?.url !== undefined) results.push({ node, trail: folderTrail(index, node) });
  }
  return results;
}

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
