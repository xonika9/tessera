import { create } from "zustand";
import { getPlatform } from "#app/platform/index";
import { parseRecents, pushRecent, RECENTS_STORAGE_KEY } from "#app/shared/recents";

interface RecentsState {
  /** Ids of the bookmarks opened last, newest first. */
  ids: string[];
}

export const useRecentsStore = create<RecentsState>(() => ({ ids: [] }));

/** Remembers that the bookmark was opened (for the empty search panel). */
export function recordOpened(id: string) {
  const ids = pushRecent(useRecentsStore.getState().ids, id);
  useRecentsStore.setState({ ids });
  void getPlatform()
    .storage.set(RECENTS_STORAGE_KEY, ids)
    .catch(() => {});
}

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** Loads the list and keeps it in sync with other New Tab pages. */
export function startRecentsSync(): () => void {
  const { storage } = getPlatform();
  let alive = true;
  const load = async () => {
    const ids = parseRecents(await storage.get<unknown>(RECENTS_STORAGE_KEY).catch(() => null));
    // Our own write echoes back through storage; the list it carries is already shown.
    if (alive && !sameIds(useRecentsStore.getState().ids, ids)) useRecentsStore.setState({ ids });
  };
  void load();
  const stop = storage.subscribe(RECENTS_STORAGE_KEY, () => void load());
  return () => {
    alive = false;
    stop();
  };
}
