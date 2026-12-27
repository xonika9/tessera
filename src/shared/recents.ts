import { z } from "zod/mini";

/** Bookmarks remembered for the empty search panel. */
export const MAX_RECENTS = 8;

export const RECENTS_STORAGE_KEY = "recentBookmarks";

/** Ids of the bookmarks opened last, newest first. */
export const RecentBookmarkIdsSchema = z
  .array(z.string().check(z.minLength(1)))
  .check(z.maxLength(MAX_RECENTS));

export function parseRecents(raw: unknown): string[] {
  const result = RecentBookmarkIdsSchema.safeParse(raw);
  return result.success ? result.data : [];
}

export function pushRecent(recents: readonly string[], id: string): string[] {
  return [id, ...recents.filter((existing) => existing !== id)].slice(0, MAX_RECENTS);
}
