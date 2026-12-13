import { z } from "zod";

/** Bookmarks remembered for the empty search panel. */
export const MAX_RECENTS = 8;

export const RECENTS_STORAGE_KEY = "recentBookmarks";

/** Ids of the bookmarks opened last, newest first. */
export const RecentsSchema = z.array(z.string().min(1)).max(MAX_RECENTS);

/** Validates a persisted list; anything invalid becomes an empty list. */
export function parseRecents(raw: unknown): string[] {
  const result = RecentsSchema.safeParse(raw);
  return result.success ? result.data : [];
}

/** `id` moves to the front; the list keeps at most `MAX_RECENTS` entries. */
export function pushRecent(recents: readonly string[], id: string): string[] {
  return [id, ...recents.filter((existing) => existing !== id)].slice(0, MAX_RECENTS);
}
