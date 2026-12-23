/** Undo history for bookmark edits made on this page (in memory; gone when the tab closes). */
export interface UndoEntry {
  /**
   * Reverts the action; may throw when the bookmarks changed too much to restore.
   * Resolves with a localized notice to show instead of "Undone", if there is one.
   */
  run(): Promise<string | undefined>;
  /** Updates bookmark ids captured by this entry after a delete undo recreates them. */
  rebind(ids: ReadonlyMap<string, string>): void;
  /** `run` continues where a failed attempt stopped, so the entry survives a failure. */
  resumable?: boolean;
}

const MAX_ENTRIES = 20;
let stack: UndoEntry[] = [];

export function pushUndo(entry: UndoEntry) {
  stack.push(entry);
  if (stack.length > MAX_ENTRIES) stack = stack.slice(-MAX_ENTRIES);
}

export function popUndo(): UndoEntry | undefined {
  return stack.pop();
}

/** Replaces stale bookmark ids in every pending undo entry that captured them. */
export function rebindUndoIds(ids: ReadonlyMap<string, string>) {
  if (ids.size === 0) return;
  for (const entry of stack) entry.rebind(ids);
}

export function undoDepth(): number {
  return stack.length;
}

export function clearUndo() {
  stack = [];
}
