import { scopedName } from "#app/platform/mode";

/** Guards the wallpaper and custom icons in IndexedDB, which every Tessera page can write. */
export const ASSETS_LOCK = "tessera:assets";

/**
 * Guards read-modify-write of the stored config. A holder of `ASSETS_LOCK` may request it,
 * never the other way round.
 */
export const CONFIG_LOCK = "tessera:config";

/** Guards read-modify-write of the recent bookmarks list. Independent of `ASSETS_LOCK` and `CONFIG_LOCK`. */
export const RECENTS_LOCK = "tessera:recents";

/** Last queued task per lock name, used only where Web Locks are unavailable. */
const queues = new Map<string, Promise<void>>();

/**
 * Runs `fn` while holding the exclusive lock `name` across all pages of this extension.
 * Without Web Locks (unit tests) it only serializes callers within this page.
 * Not reentrant: requesting the same lock inside `fn` deadlocks.
 */
export async function withCrossPageLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const scoped = scopedName(name);
  const locks = globalThis.navigator?.locks;
  if (locks) return await locks.request(scoped, fn);
  const run = (queues.get(scoped) ?? Promise.resolve()).then(fn);
  queues.set(
    scoped,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}
