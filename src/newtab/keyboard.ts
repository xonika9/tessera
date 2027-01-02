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

/** The key belongs to an IME composition (229 is how older engines report it). */
export function isImeEvent(event: KeyLike): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

/**
 * Applies a key pressed before the lazy search input has mounted: printable characters append
 * their text and plain Backspace deletes the last code point. Returns `null` when the key should
 * not edit the buffered query (shortcuts, named keys, or IME composition).
 */
export function appendSearchKey(query: string, event: KeyLike): string | null {
  if (isImeEvent(event)) return null;
  if (event.key === "Backspace" && !event.metaKey && !event.ctrlKey && !event.altKey) {
    return [...query].slice(0, -1).join("");
  }
  if (isPrintableKey(event) || (event.key === " " && producesText(event))) {
    return query + event.key;
  }
  return null;
}

export type OverlayKind = "menu" | "dialog" | "search";

/**
 * Whether the global handler must close an overlay on Escape: only before its lazy chunk has
 * mounted (once mounted, Base UI's own dismiss owns Escape), and never during IME composition
 * (Base UI skips those so the editor can cancel composition without losing its draft).
 */
export function shouldCloseOverlayOnEscape(
  event: KeyLike,
  overlay: OverlayKind | null,
  mounted: boolean,
): boolean {
  return event.key === "Escape" && overlay !== null && !mounted && !isImeEvent(event);
}

/**
 * A key press that types one visible character: any script (Latin, Cyrillic, …), no shortcut
 * modifiers, not part of an IME composition, not whitespace or a named key like `Enter`.
 */
export function isPrintableKey(event: KeyLike): boolean {
  if (isImeEvent(event) || event.key === "Process") return false;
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
  if (isImeEvent(event)) return null;
  if (event.key === "?" && producesText(event)) return { type: "shortcuts" };
  if (!options.searchEnabled) return null;
  const hasExactlyOneModifier = event.ctrlKey !== event.metaKey;
  if (
    hasExactlyOneModifier &&
    !event.altKey &&
    (event.key.toLowerCase() === "k" || event.code === "KeyK")
  ) {
    return { type: "search", query: "", caret: "select" };
  }
  if (event.key === "/" && producesText(event)) return { type: "search", query: "", caret: "end" };
  if (isPrintableKey(event)) return { type: "search", query: event.key, caret: "end" };
  return null;
}

export type EditShortcutAction = "selectAll" | "cut" | "copy" | "paste" | "undo";

const EDIT_SHORTCUT_KEYS: Record<string, EditShortcutAction> = {
  a: "selectAll",
  x: "cut",
  c: "copy",
  v: "paste",
  z: "undo",
};

const EDIT_SHORTCUT_CODES: Record<string, EditShortcutAction> = {
  KeyA: "selectAll",
  KeyX: "cut",
  KeyC: "copy",
  KeyV: "paste",
  KeyZ: "undo",
};

function lookupEditShortcut(event: KeyLike): EditShortcutAction | null {
  return (
    EDIT_SHORTCUT_KEYS[event.key.toLowerCase()] ??
    (event.code === undefined ? undefined : EDIT_SHORTCUT_CODES[event.code]) ??
    null
  );
}

/**
 * `⌘`/`Ctrl` + A/X/C/V/Z by the character typed or the physical key, so the shortcuts keep
 * working on non-Latin layouts (Russian `ф`, `ч`, `с`, `м`, `я`). Rejects extra modifiers
 * (`Alt`, `Shift`), both Ctrl and Meta together, and IME composition.
 */
export function resolveEditShortcut(event: KeyLike): EditShortcutAction | null {
  if (isImeEvent(event)) return null;
  if (event.ctrlKey === event.metaKey || event.altKey || event.shiftKey) return null;
  return lookupEditShortcut(event);
}

const NAVIGATION_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"] as const;

export type NavigationKey = (typeof NAVIGATION_KEYS)[number];

export function isNavigationKey(key: string): key is NavigationKey {
  return (NAVIGATION_KEYS as readonly string[]).includes(key);
}

/**
 * Number of columns in a laid-out grid: how many leading tiles share the first tile's row.
 * Stops reading `tops` as soon as the second row starts, so callers can stream measurements.
 */
export function countColumns(tops: Iterable<number>): number {
  let first: number | undefined;
  let count = 0;
  for (const top of tops) {
    if (first === undefined) {
      first = top;
    } else if (Math.abs(top - first) > 1) {
      return Math.max(1, count);
    }
    count++;
  }
  return Math.max(1, count);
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
      return Math.max(rowStart, current - 1);
    case "ArrowRight":
      return Math.min(last, rowStart + cols - 1, current + 1);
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

export type NavigationFocus = { kind: "tile"; id: string } | { kind: "empty" } | null;

/**
 * Where keyboard focus goes after the shown folder changed from `previous` to `next`
 * (folder id paths). Entering a folder (or explicitly choosing one in search) focuses its
 * first tile, or the empty-folder container when it has none; going up focuses the tile of
 * the folder just left. Other changes (switching the root tab, a repaired path) leave focus
 * alone.
 */
export function focusDestinationAfterNavigation(
  previous: readonly string[],
  next: readonly string[],
  childIds: readonly string[],
  explicitFolder = false,
): NavigationFocus {
  const startsWith = (path: readonly string[], prefix: readonly string[]) =>
    prefix.every((id, i) => path[i] === id);
  const enter = (): NavigationFocus => {
    const first = childIds[0];
    return first === undefined ? { kind: "empty" } : { kind: "tile", id: first };
  };
  if (explicitFolder) return enter();
  if (next.length > previous.length && startsWith(next, previous)) return enter();
  if (next.length < previous.length && startsWith(previous, next)) {
    const left = previous[next.length];
    return left !== undefined && childIds.includes(left) ? { kind: "tile", id: left } : null;
  }
  return null;
}

/** The tile id from `focusDestinationAfterNavigation`, or `null` when there is none. */
export function focusTargetAfterNavigation(
  previous: readonly string[],
  next: readonly string[],
  childIds: readonly string[],
  explicitFolder = false,
): string | null {
  const target = focusDestinationAfterNavigation(previous, next, childIds, explicitFolder);
  return target?.kind === "tile" ? target.id : null;
}
