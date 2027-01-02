import { create } from "zustand";
import { getPlatform } from "#app/platform/index";
import { RECENTS_LOCK, withCrossPageLock } from "#app/shared/locks";
import { parseRecents, pushRecent, RECENTS_STORAGE_KEY } from "#app/shared/recents";

interface RecentsState {
  /** Ids of the bookmarks opened last, newest first. */
  ids: string[];
  /** The stored list was read at least once; until then `ids` only has what this page opened. */
  loaded: boolean;
}

export const useRecentsStore = create<RecentsState>(() => ({ ids: [], loaded: false }));

/** Bookmarks opened here that have not yet entered a `storage.set`, newest first. */
let unsaved: string[] = [];
/** Bookmarks currently being persisted by an in-flight `storage.set`, newest first. */
let inFlight: string[] = [];
let saveTail: Promise<void> = Promise.resolve();
let activeWrites = 0;
let writeSeq = 0;
const deferredReloads = new Set<() => void>();

const withPending = (ids: string[]) =>
  unsaved.reduceRight(pushRecent, inFlight.reduceRight(pushRecent, ids));

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** Shows a list read from storage, keeping bookmarks opened here since then on top. */
function applyStored(raw: unknown) {
  const ids = withPending(parseRecents(raw));
  const state = useRecentsStore.getState();
  // Our own write echoes back through storage; the list it carries is already shown.
  if (state.loaded && sameIds(state.ids, ids)) return;
  useRecentsStore.setState({ ids, loaded: true });
}

async function saveUnsaved() {
  if (unsaved.length === 0) return;
  const { storage } = getPlatform();
  activeWrites += 1;
  writeSeq += 1;
  try {
    await withCrossPageLock(RECENTS_LOCK, async () => {
      if (unsaved.length === 0) return;
      // Re-read inside the lock so another page's recent entries are never overwritten;
      // a failed read aborts before writing so we never clobber an unreadable list.
      const raw = await storage.get<unknown>(RECENTS_STORAGE_KEY);
      inFlight = unsaved;
      unsaved = [];
      const merged = inFlight.reduceRight(pushRecent, parseRecents(raw));
      try {
        await storage.set(RECENTS_STORAGE_KEY, merged);
      } catch (failure) {
        unsaved = unsaved.reduceRight(pushRecent, inFlight);
        inFlight = [];
        throw failure;
      }
      inFlight = [];
      applyStored(merged);
    });
  } catch (failure) {
    console.warn("[tessera] saving recent bookmarks failed:", failure);
  } finally {
    activeWrites -= 1;
    if (activeWrites === 0 && deferredReloads.size > 0) {
      const pendingReloads = [...deferredReloads];
      deferredReloads.clear();
      for (const runReload of pendingReloads) runReload();
    }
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
  let requestId = 0;
  const load = async () => {
    const id = ++requestId;
    const writesBefore = writeSeq;
    let raw: unknown;
    try {
      raw = await storage.get<unknown>(RECENTS_STORAGE_KEY);
    } catch (failure) {
      console.warn("[tessera] loading recent bookmarks failed:", failure);
      return;
    }
    if (!alive || id !== requestId) return;
    if (activeWrites > 0 || writeSeq !== writesBefore) {
      if (activeWrites > 0) deferredReloads.add(load);
      else void load();
      return;
    }
    applyStored(raw);
  };
  void load();
  const stop = storage.subscribe(RECENTS_STORAGE_KEY, () => void load());
  return () => {
    alive = false;
    deferredReloads.delete(load);
    stop();
  };
}
