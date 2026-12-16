import {
  type FocusEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  countColumns,
  NAVIGATION_KEYS,
  type NavigationKey,
  navigateIndex,
} from "#app/newtab/keyboard";
import { openTileMenu } from "#app/newtab/menus";
import { hasOverlay, useUiStore } from "#app/newtab/state/ui-store";

const tilesOf = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLElement>("[data-node-id]"),
];

function* tileRowTops(tiles: readonly HTMLElement[]): Generator<number> {
  for (const tile of tiles) yield Math.round(tile.getBoundingClientRect().top);
}

/**
 * Roving tabindex for a group of tiles: the group is a single Tab stop (the tile that last had
 * focus, the first one at the start), arrow keys move focus by the grid's real columns, and the
 * keys a mouse user gets from clicking work on the focused tile: `Space` selects, `Shift+F10` /
 * the Menu key opens its context menu. `Enter` and `⌘Enter` are the tile's own click.
 * `singleRow` is for the dock, where tiles that wrap out of view are not reachable: the Tab stop
 * follows the visible first row and reconciles when the row shrinks past the focused tile.
 */
export function useRovingFocus(ids: readonly string[], { singleRow = false } = {}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const lastIndex = useRef(0);
  const previousIds = useRef(ids);
  const [visibleCount, setVisibleCount] = useState(ids.length);

  const measureRow = useCallback(() => {
    const container = containerRef.current;
    if (!singleRow || !container) return;
    const tiles = tilesOf(container);
    if (tiles.length === 0) return;
    const columns = countColumns(tiles.map((el) => Math.round(el.getBoundingClientRect().top)));
    setVisibleCount((current) => (current === columns ? current : columns));
  }, [singleRow]);

  // Layout changes from config or items arrive through React renders; container width changes
  // from the viewport arrive through the ResizeObserver.
  useLayoutEffect(() => {
    if (!singleRow) return;
    measureRow();
  });

  useEffect(() => {
    if (!singleRow) return;
    const container = containerRef.current;
    if (!container) return;
    measureRow();
    const observer = new ResizeObserver(measureRow);
    observer.observe(container);
    return () => observer.disconnect();
  }, [singleRow, measureRow]);

  const visibleLimit = singleRow ? Math.max(1, Math.min(visibleCount, ids.length)) : ids.length;
  const visibleIds = singleRow ? ids.slice(0, visibleLimit) : ids;
  const activeIndex = activeId === null ? -1 : visibleIds.indexOf(activeId);
  const tabStopId =
    visibleIds[activeIndex >= 0 ? activeIndex : Math.min(lastIndex.current, visibleIds.length - 1)];

  const focusTile = useCallback((id: string) => {
    const container = containerRef.current;
    if (!container) return false;
    const tile = tilesOf(container).find((el) => el.dataset.nodeId === id);
    tile?.focus();
    return tile !== undefined;
  }, []);

  // The dock row shrank past its focused tile: bring the roving stop back into the visible row,
  // and move focus with it only when focus is inside the dock.
  useEffect(() => {
    if (!singleRow || activeId === null) return;
    const index = ids.indexOf(activeId);
    if (index < visibleLimit) return;
    const nextIndex = Math.max(0, Math.min(lastIndex.current, visibleLimit - 1));
    const nextId = ids[nextIndex];
    if (nextId === undefined) return;
    lastIndex.current = nextIndex;
    const container = containerRef.current;
    const focused = document.activeElement;
    if (container && focused instanceof HTMLElement && container.contains(focused)) {
      focusTile(nextId);
    }
    setActiveId(nextId);
  }, [singleRow, activeId, ids, visibleLimit, focusTile]);

  // The focused tile was deleted or moved away: keep focus in the group instead of on <body>.
  useEffect(() => {
    const before = previousIds.current;
    previousIds.current = ids;
    if (activeId === null || ids.includes(activeId) || !before.includes(activeId)) return;
    if (document.activeElement !== document.body || hasOverlay()) return;
    const next = ids[Math.min(lastIndex.current, ids.length - 1)];
    if (next !== undefined) focusTile(next);
  }, [ids, activeId, focusTile]);

  const onFocus = (event: FocusEvent<HTMLElement>) => {
    const id = (event.target as Element).closest<HTMLElement>("[data-node-id]")?.dataset.nodeId;
    if (id === undefined) return;
    lastIndex.current = Math.max(0, ids.indexOf(id));
    setActiveId(id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const tile = (event.target as Element).closest<HTMLElement>("[data-node-id]");
    const id = tile?.dataset.nodeId;
    if (!tile || id === undefined || event.defaultPrevented) return;
    const { key } = event;

    if (NAVIGATION_KEYS.includes(key)) {
      const plain = !event.shiftKey && !event.altKey;
      const toEnds = (key === "Home" || key === "End") && (event.ctrlKey || event.metaKey);
      // `⌘←`/`Alt+←` are the browser's Back; arrows with Shift or ⌘ are left to it.
      if (!plain || ((event.ctrlKey || event.metaKey) && !toEnds)) return;
      const tiles = tilesOf(event.currentTarget);
      const columns = countColumns(tileRowTops(tiles));
      const reachable = singleRow ? tiles.slice(0, columns) : tiles;
      const from = reachable.indexOf(tile);
      if (from < 0) return;
      event.preventDefault();
      const to = navigateIndex(key as NavigationKey, from, reachable.length, columns, toEnds);
      reachable[to]?.focus();
    } else if (key === " " && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Space would scroll the page (link) or open the folder (button): it selects instead.
      event.preventDefault();
      if (!event.repeat) useUiStore.getState().toggleSelect(id);
    } else if (key === "ContextMenu" || (key === "F10" && event.shiftKey)) {
      event.preventDefault();
      const folderId = tile.closest<HTMLElement>("[data-drop-container]")?.dataset.dropContainer;
      if (folderId) openTileMenu(tile, folderId);
    } else if (
      key === "Enter" &&
      (event.repeat || event.ctrlKey || event.metaKey || event.shiftKey)
    ) {
      event.preventDefault();
      // Holding Enter must not open the same page over and over.
      if (event.repeat) return;
      // A button's Enter click drops the modifiers (a link's keeps them); click it ourselves so
      // `⌘Enter` is `⌘`-click (background tab) and `Shift+Enter` is Shift-click (select).
      tile.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
        }),
      );
    }
  };

  // A button clicks on Space *release*; the selection was already toggled on key down.
  const onKeyUp = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === " " && (event.target as Element).closest("[data-node-id]")) {
      event.preventDefault();
    }
  };

  return { containerRef, tabStopId, focusTile, onFocus, onKeyDown, onKeyUp };
}
