import { create } from "zustand";
import { getPlatform } from "#app/platform/index";
import { parseRecents, pushRecent, RECENTS_STORAGE_KEY } from "#app/shared/recents";

interface RecentsState {
  /** Ids of the bookmarks opened last, newest first. */
  ids: string[];
  /** The stored list was read at least once; until then `ids` only has what this page opened. */
  loaded: boolean;
}

export const useRecentsStore = create<RecentsState>(() => ({ ids: [], loaded: false }));

/** Bookmarks opened here that storage has not accepted yet, newest first. */
let unsaved: string[] = [];
let saveTail: Promise<void> = Promise.resolve();

const withUnsaved = (ids: string[]) => unsaved.reduceRight(pushRecent, ids);

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** Shows a list read from storage, keeping bookmarks opened here since then on top. */
function applyStored(raw: unknown) {
  const ids = withUnsaved(parseRecents(raw));
  const state = useRecentsStore.getState();
  // Our own write echoes back through storage; the list it carries is already shown.
  if (state.loaded && sameIds(state.ids, ids)) return;
  useRecentsStore.setState({ ids, loaded: true });
}

async function saveUnsaved() {
  if (unsaved.length === 0) return;
  const { storage } = getPlatform();
  try {
    // Writing before the stored list is known would erase it, so a failed read skips the write.
    if (!useRecentsStore.getState().loaded) {
      applyStored(await storage.get<unknown>(RECENTS_STORAGE_KEY));
    }
    const saving = unsaved;
    await storage.set(RECENTS_STORAGE_KEY, useRecentsStore.getState().ids);
    if (unsaved === saving) unsaved = [];
  } catch (failure) {
    console.warn("[tessera] saving recent bookmarks failed:", failure);
  }
}

/** Remembers that the bookmark was opened (for the empty search panel). */
export function recordOpened(id: string) {
  unsaved = pushRecent(unsaved, id);
  useRecentsStore.setState((s) => ({ ids: pushRecent(s.ids, id) }));
  saveTail = saveTail.then(saveUnsaved);
}

/** Loads the list and keeps it in sync with other New Tab pages. */
export function startRecentsSync(): () => void {
  const { storage } = getPlatform();
  let alive = true;
  const load = async () => {
    let raw: unknown;
    try {
      raw = await storage.get<unknown>(RECENTS_STORAGE_KEY);
    } catch (failure) {
      console.warn("[tessera] loading recent bookmarks failed:", failure);
      return;
    }
    if (alive) applyStored(raw);
  };
  void load();
  const stop = storage.subscribe(RECENTS_STORAGE_KEY, () => void load());
  return () => {
    alive = false;
    stop();
  };
}
