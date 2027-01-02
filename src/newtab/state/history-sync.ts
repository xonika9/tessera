import { folderFromHash, useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { currentPathTo } from "#app/shared/tree";
import { folderHash } from "#app/shared/url";

interface HistoryEntry {
  tesseraPath: string[];
  /** Position of this entry among the entries this page created (0 = first). */
  tesseraIndex: number;
  /** Paths of entries 0..tesseraIndex, so a reload can still step back through them. */
  tesseraTrail?: string[][];
}

const sameRoute = (a: string[] | undefined, b: string[]) =>
  a !== undefined && a.length === b.length && a.every((id, i) => id === b[i]);

const isPath = (value: unknown): value is string[] =>
  Array.isArray(value) && Array.from(value).every((id) => typeof id === "string");

/** Parses a history state entry left by this page, dropping malformed fields. */
function parseEntry(raw: unknown): Partial<HistoryEntry> {
  if (!raw || typeof raw !== "object") return {};
  const saved = raw as {
    tesseraPath?: unknown;
    tesseraIndex?: unknown;
    tesseraTrail?: unknown;
  };
  const path = saved.tesseraPath;
  const index = saved.tesseraIndex;
  const trail = saved.tesseraTrail;
  return {
    tesseraPath: isPath(path) ? path : undefined,
    tesseraIndex:
      typeof index === "number" && Number.isInteger(index) && index >= 0 ? index : undefined,
    tesseraTrail: Array.isArray(trail) && Array.from(trail).every(isPath) ? trail : undefined,
  };
}

/** `#folder=<id>` for a subfolder (same format as "Open in new tab"), no hash at a root. */
function urlFor(path: string[]): string {
  const base = `${window.location.pathname}${window.location.search}`;
  const last = path[path.length - 1];
  return path.length > 1 && last ? `${base}#${folderHash(last)}` : base;
}

/**
 * Makes folder navigation part of the browser history, so Back — including the
 * trackpad swipe on macOS — returns to the previous folder instead of leaving the
 * New Tab page, and Forward re-enters it. Going up to exactly the previous folder
 * (Escape, a breadcrumb) steps back in history instead of adding an entry.
 * Bookmark changes that only clean up the path replace the current entry.
 */
export function startHistorySync(): () => void {
  /** Paths of the entries this page created, indexed by `tesseraIndex`. */
  let stack: string[][] = [];
  let position = 0;
  /** Set while a path change comes from Back/Forward (or a step back we triggered). */
  let applyingHistoryStep = false;
  /** True while an async `history.back()` we triggered is waiting for its `popstate`. */
  let pendingBack = false;

  const applyPath = (path: string[]) => {
    if (sameRoute(useBookmarksStore.getState().path, path)) return;
    applyingHistoryStep = true;
    try {
      useBookmarksStore.setState({ path });
    } finally {
      applyingHistoryStep = false;
    }
  };

  const record = (path: string[], mode: "push" | "replace") => {
    pendingBack = false;
    if (mode === "push") {
      stack = [...stack.slice(0, position + 1), path];
      position = stack.length - 1;
    } else {
      stack[position] = path;
    }
    const trail = stack.slice(0, position + 1);
    const entry: HistoryEntry = {
      tesseraPath: path,
      tesseraIndex: position,
      ...(Array.from(trail).every((item): item is string[] => item !== undefined)
        ? { tesseraTrail: trail }
        : {}),
    };
    if (mode === "push") history.pushState(entry, "", urlFor(path));
    else history.replaceState(entry, "", urlFor(path));
  };

  const start = () => {
    const state = useBookmarksStore.getState();
    const saved = parseEntry(history.state);
    // A root folder has no hash, so after a reload only the saved entry knows which one it was.
    const restored =
      saved.tesseraPath && !folderFromHash(state.index)
        ? currentPathTo(state.index, saved.tesseraPath)
        : null;
    const path = restored ?? state.path;
    // Entries before this one belong to the page's earlier life: keep counting from there.
    position = saved.tesseraIndex ?? 0;
    stack =
      saved.tesseraTrail && saved.tesseraTrail.length === position + 1
        ? saved.tesseraTrail.map((item) => [...item])
        : [];
    record(path, "replace");
    applyPath(path);
  };

  const stopStore = useBookmarksStore.subscribe((state, prev) => {
    if (!state.loaded) return;
    if (!prev.loaded) {
      start();
      return;
    }
    if (sameRoute(prev.path, state.path)) return;
    if (applyingHistoryStep) return;
    // A bookmarks reload (new index) only repairs the path: no new history step.
    if (state.index !== prev.index) {
      record(state.path, "replace");
      return;
    }
    if (position > 0 && sameRoute(stack[position - 1], state.path)) {
      // Undo the store change and let Back apply it, so history stays a clean stack.
      applyPath(prev.path);
      if (pendingBack) return;
      pendingBack = true;
      try {
        history.back();
      } catch (error) {
        pendingBack = false;
        throw error;
      }
      return;
    }
    record(state.path, "push");
  });

  const onPopState = (event: PopStateEvent) => {
    pendingBack = false;
    const entry = parseEntry(event.state);
    if (!entry.tesseraPath || entry.tesseraIndex === undefined) return;
    const state = useBookmarksStore.getState();
    if (!state.loaded) return;
    // The folder may have been moved or deleted since: rebuild its current trail.
    const path = currentPathTo(state.index, entry.tesseraPath);
    if (!path) return;
    position = entry.tesseraIndex;
    if (entry.tesseraTrail && entry.tesseraTrail.length === position + 1) {
      stack = entry.tesseraTrail.map((item) => [...item]);
    }
    // Keep this history entry and its URL in sync with the resolved trail without
    // adding a step (deepest surviving ancestor, or the moved folder's new path).
    record(path, "replace");
    applyPath(path);
  };
  window.addEventListener("popstate", onPopState);

  if (useBookmarksStore.getState().loaded) start();
  return () => {
    pendingBack = false;
    applyingHistoryStep = false;
    stopStore();
    window.removeEventListener("popstate", onPopState);
  };
}
