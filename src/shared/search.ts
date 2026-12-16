import type { BookmarkNode } from "#app/platform/types";
import { displayFolderTitle, folderTrail, type NodeIndex } from "#app/shared/tree";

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
export function resultsForIds(
  index: NodeIndex,
  ids: readonly string[],
  untitledTitle?: string,
): SearchResult[] {
  const results: SearchResult[] = [];
  for (const id of ids) {
    const node = index.get(id);
    if (node?.url !== undefined) {
      results.push({ node, trail: folderTrail(index, node, untitledTitle) });
    }
  }
  return results;
}

export interface SearchResult {
  node: BookmarkNode;
  /** Folder titles leading to the node, e.g. `["Bookmarks Bar", "Development"]`. */
  trail: string[];
}

interface PreparedNode {
  title: string;
  url: string | undefined;
  titleLower: string;
  haystack: string;
  words?: string[];
}

// Normalized strings are cached per node object; old trees stay collectable, and the raw
// title/url check still catches in-place mutations or locale changes for untitled folders.
const preparedNodes = new WeakMap<BookmarkNode, PreparedNode>();

function prepareNode(node: BookmarkNode, title: string): PreparedNode {
  const cached = preparedNodes.get(node);
  if (cached && cached.title === title && cached.url === node.url) return cached;
  const titleLower = title.toLowerCase();
  const prepared: PreparedNode = {
    title,
    url: node.url,
    titleLower,
    haystack: `${title}\n${node.url ?? ""}`.toLowerCase(),
  };
  preparedNodes.set(node, prepared);
  return prepared;
}

function rank(prepared: PreparedNode, query: string, tokens: readonly string[]): number {
  if (prepared.titleLower.startsWith(query)) return 0;
  if (prepared.words === undefined) {
    prepared.words = prepared.titleLower.split(/[\s\-_./]+/);
  }
  if (prepared.words.some((word) => word.startsWith(query))) return 1;
  if (prepared.titleLower.includes(query)) return 2;
  if (tokens.every((token) => prepared.titleLower.includes(token))) return 3;
  return 4;
}

interface Match {
  node: BookmarkNode;
  title: string;
  score: number;
}

function compareMatches(a: Match, b: Match): number {
  return a.score - b.score || a.title.length - b.title.length || a.title.localeCompare(b.title);
}

function insertTop(top: Match[], match: Match, limit: number) {
  let lo = 0;
  let hi = top.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const existing = top[mid];
    if (existing !== undefined && compareMatches(existing, match) <= 0) lo = mid + 1;
    else hi = mid;
  }
  // Equal matches keep the earlier-iterated node, matching stable sort order.
  if (lo >= limit) return;
  if (top.length === limit) top.pop();
  top.splice(lo, 0, match);
}

/**
 * Instant search over every bookmark and folder: each whitespace-separated
 * token must occur in the title or URL (case-insensitive). Exact title-prefix
 * hits rank first, title hits containing all tokens next, URL-only hits last.
 */
export function searchBookmarks(
  index: NodeIndex,
  rawQuery: string,
  limit = 50,
  untitledTitle?: string,
): SearchResult[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const tokens = query.split(/\s+/);
  // Typical limits stay cheap with sorted insertion; larger or unusual limits keep the full sort.
  const cap =
    Number.isFinite(limit) && limit > 0 && Math.trunc(limit) <= 256 ? Math.trunc(limit) : 0;
  const top: Match[] = [];
  const matches: Match[] = [];
  for (const node of index.values()) {
    // Skip the invisible root and the top-level folders (Bookmarks Bar, …).
    if (node.parentId === undefined || !index.get(node.parentId)?.parentId) continue;
    const title =
      untitledTitle !== undefined && node.url === undefined
        ? displayFolderTitle(node.title, untitledTitle)
        : node.title;
    const prepared = prepareNode(node, title);
    if (!tokens.every((token) => prepared.haystack.includes(token))) continue;
    const match: Match = { node, title, score: rank(prepared, query, tokens) };
    if (cap === 0) {
      matches.push(match);
    } else if (top.length < cap) {
      insertTop(top, match, cap);
    } else {
      const worst = top[top.length - 1];
      if (worst !== undefined && compareMatches(match, worst) < 0) insertTop(top, match, cap);
    }
  }
  const ordered = cap === 0 ? matches.sort(compareMatches).slice(0, limit) : top;
  return ordered.map(({ node }) => ({ node, trail: folderTrail(index, node, untitledTitle) }));
}
