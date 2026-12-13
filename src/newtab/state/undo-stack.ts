/** Undo history for bookmark edits made on this page (in memory; gone when the tab closes). */
export interface UndoEntry {
  /** Reverts the action; may throw when the bookmarks changed too much to restore. */
  run(): Promise<void>;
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

export function undoDepth(): number {
  return stack.length;
}

export function clearUndo() {
  stack = [];
}
