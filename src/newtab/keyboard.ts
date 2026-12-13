/**
 * Pure keyboard logic for the New Tab page: which key presses open search or the shortcuts
 * sheet, how arrow keys move between tiles, and where focus goes after changing folders.
 * Nothing here touches the DOM, so it is unit-tested directly.
 */

export interface KeyLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * True when the modifiers do not turn the key into a shortcut: none, Shift only, or Ctrl+Alt
 * together (that is how Windows reports AltGr, which many layouts use for ordinary characters).
 */
function producesText(event: KeyLike): boolean {
  return !event.metaKey && event.ctrlKey === event.altKey;
}

/**
 * A key press that types one visible character: any script (Latin, Cyrillic, …), no shortcut
 * modifiers, not part of an IME composition, not whitespace or a named key like `Enter`.
 */
export function isPrintableKey(event: KeyLike): boolean {
  if (event.isComposing || event.keyCode === 229 || event.key === "Process") return false;
  if (!producesText(event)) return false;
  // One code point (so `Enter`, `Dead`, `ArrowUp` are out) that is not blank or a control character.
  if ([...event.key].length !== 1) return false;
  return !/^[\s\p{Cc}]$/u.test(event.key);
}

export type GlobalKeyAction =
  | { type: "search"; query: string; caret: "select" | "end" }
  | { type: "shortcuts" };

/**
 * Page-level keys that need no focused tile: `/` and `⌘K`/`Ctrl+K` open search, `?` opens the
 * shortcuts sheet, and any other printable character opens search with that character typed.
 * `/` and `?` are matched by the character they produce, so they work on any layout that has
 * them; `K` also matches the physical key so `⌘K` works on a Russian layout.
 */
export function resolveGlobalKey(
  event: KeyLike,
  options: { searchEnabled: boolean },
): GlobalKeyAction | null {
  if (event.isComposing || event.keyCode === 229) return null;
  if (event.key === "?" && producesText(event)) return { type: "shortcuts" };
  if (!options.searchEnabled) return null;
  const modifier = event.ctrlKey !== event.metaKey; // exactly one of ⌘ / Ctrl
  if (modifier && !event.altKey && (event.key.toLowerCase() === "k" || event.code === "KeyK")) {
    return { type: "search", query: "", caret: "select" };
  }
  if (event.key === "/" && producesText(event)) return { type: "search", query: "", caret: "end" };
  if (isPrintableKey(event)) return { type: "search", query: event.key, caret: "end" };
  return null;
}

export type NavigationKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End";

export const NAVIGATION_KEYS: readonly string[] = [
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
];

/** Number of columns in a laid-out grid: how many leading tiles share the first tile's row. */
export function countColumns(tops: readonly number[]): number {
  const first = tops[0];
  if (first === undefined) return 1;
  const next = tops.findIndex((top) => Math.abs(top - first) > 1);
  return next === -1 ? tops.length : Math.max(1, next);
}

/**
 * Index of the tile to focus after `key` pressed on tile `current` of a grid with `columns`
 * columns. No wrap-around. Down from a shorter last row lands on the last tile; `Home`/`End`
 * go to the row's ends, or to the first/last tile overall when `toEnds` is set.
 */
export function navigateIndex(
  key: NavigationKey,
  current: number,
  count: number,
  columns: number,
  toEnds = false,
): number {
  if (count <= 0) return -1;
  const last = count - 1;
  const cols = Math.max(1, Math.min(columns, count));
  const rowStart = Math.floor(current / cols) * cols;
  switch (key) {
    case "ArrowLeft":
      return Math.max(0, current - 1);
    case "ArrowRight":
      return Math.min(last, current + 1);
    case "ArrowUp":
      return current - cols >= 0 ? current - cols : current;
    case "ArrowDown":
      if (current + cols <= last) return current + cols;
      return Math.floor(last / cols) > Math.floor(current / cols) ? last : current;
    case "Home":
      return toEnds ? 0 : rowStart;
    case "End":
      return toEnds ? last : Math.min(last, rowStart + cols - 1);
  }
}

/**
 * Which tile to focus after the shown folder changed from `previous` to `next` (folder id
 * paths). Entering a folder focuses its first tile; going up focuses the tile of the folder
 * just left. Other changes (switching the root tab, a repaired path) leave focus alone.
 */
export function focusTargetAfterNavigation(
  previous: readonly string[],
  next: readonly string[],
  childIds: readonly string[],
): string | null {
  const startsWith = (path: readonly string[], prefix: readonly string[]) =>
    prefix.every((id, i) => path[i] === id);
  if (next.length > previous.length && startsWith(next, previous)) return childIds[0] ?? null;
  if (next.length < previous.length && startsWith(previous, next)) {
    const left = previous[next.length];
    return left !== undefined && childIds.includes(left) ? left : null;
  }
  return null;
}
