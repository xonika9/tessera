import type { PointerEvent as ReactPointerEvent } from "react";
import { create } from "zustand";
import { type DropTarget, dropNodes, isValidDrop } from "#app/newtab/actions";
import { orderIds } from "#app/newtab/dnd/plan";
import { useBookmarksStore, visibleSelection } from "#app/newtab/state/bookmarks-store";
import { useUiStore } from "#app/newtab/state/ui-store";

/**
 * Pointer-driven drag-and-drop (no native HTML5 DnD, so the ghost, hit-testing,
 * and click suppression stay fully under our control and testable).
 */
interface DragState {
  active: boolean;
  ids: string[];
  x: number;
  y: number;
  target: DropTarget | null;
}

export const useDragStore = create<DragState>(() => ({
  active: false,
  ids: [],
  x: 0,
  y: 0,
  target: null,
}));

const DRAG_THRESHOLD = 5;
/** Inner share of a folder icon that means "drop into" rather than "drop beside". */
const INTO_INSET = 0.12;
/** Distance from a vertical edge of `.main` where drag auto-scroll starts, in CSS px. */
const AUTO_SCROLL_EDGE = 56;
/** Fastest auto-scroll speed, in CSS px per second, when the pointer is at the very edge. */
const AUTO_SCROLL_MAX_SPEED = 1200;
/** Slowest auto-scroll speed once the pointer is inside the edge zone, in CSS px per second. */
const AUTO_SCROLL_MIN_SPEED = 120;

let suppressClick = false;
let suppressClickTimer: number | undefined;
let stopWaitingForRelease: (() => void) | null = null;
let activeSessionCleanup: (() => void) | null = null;
let isMarqueeActive: () => boolean = () => false;

/** Registers a marquee-active check without creating an import cycle with `marquee.ts`. */
export function registerMarqueeActiveCheck(check: () => boolean) {
  isMarqueeActive = check;
}

function clearSuppressTimer() {
  if (suppressClickTimer === undefined) return;
  window.clearTimeout(suppressClickTimer);
  suppressClickTimer = undefined;
}

function clearClickSuppression() {
  clearSuppressTimer();
  suppressClick = false;
}

function cancelPendingReleaseSuppression() {
  stopWaitingForRelease?.();
  clearClickSuppression();
}

/** True (once) for the click that the browser fires right after a drag ends. */
export function consumeSuppressedClick(): boolean {
  const value = suppressClick;
  clearClickSuppression();
  return value;
}

/** Swallows the click fired by the current pointer release, but nothing after it. */
function suppressClickUntilAfterUp() {
  clearSuppressTimer();
  suppressClick = true;
  suppressClickTimer = window.setTimeout(clearClickSuppression, 0);
}

function isForeignPointerCancel(ev: PointerEvent, pointerId: number): boolean {
  // Synthetic `new PointerEvent("pointercancel")` defaults to `pointerId === 0`; treat it as wildcard.
  if (ev.pointerId === 0 && !ev.isTrusted) return false;
  return ev.pointerId !== pointerId;
}

/**
 * After Escape cancels an active drag the pointer button is still down. Suppress the click its
 * release may fire, but clear that suppression if the gesture ends via pointercancel or blur.
 */
function suppressClickOnNextRelease(pointerId: number) {
  cancelPendingReleaseSuppression();
  suppressClick = true;
  const onPointerUp = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    stopWaiting();
    suppressClickUntilAfterUp();
  };
  const onPointerCancel = (ev: PointerEvent) => {
    if (isForeignPointerCancel(ev, pointerId)) return;
    onAbort();
  };
  const onAbort = () => {
    stopWaiting();
    clearClickSuppression();
  };
  const stopWaiting = () => {
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerCancel);
    window.removeEventListener("blur", onAbort);
    stopWaitingForRelease = null;
  };
  stopWaitingForRelease = stopWaiting;
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerCancel);
  window.addEventListener("blur", onAbort);
}

interface TileBox {
  el: HTMLElement;
  rect: DOMRect;
}

interface TileRow {
  top: number;
  bottom: number;
  tiles: TileBox[];
}

interface ClipBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The part of the viewport left visible by `parent` and its ancestors that clip overflow. */
function clipBoxOf(parent: HTMLElement | null): ClipBox {
  const clip = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  for (let el = parent; el; el = el.parentElement) {
    const style = getComputedStyle(el);
    const clipsX = style.overflowX !== "visible";
    const clipsY = style.overflowY !== "visible";
    if (!clipsX && !clipsY) continue;
    const box = el.getBoundingClientRect();
    if (clipsX) {
      clip.left = Math.max(clip.left, box.left);
      clip.right = Math.min(clip.right, box.right);
    }
    if (clipsY) {
      clip.top = Math.max(clip.top, box.top);
      clip.bottom = Math.min(clip.bottom, box.bottom);
    }
  }
  return clip;
}

/** Tiles of `container` that are at least partly visible. */
function visibleTiles(container: HTMLElement): TileBox[] {
  // Tiles share their parent, so its clipping is measured once. Only for this call: scrolling
  // moves these boxes between frames.
  const clips = new Map<HTMLElement | null, ClipBox>();
  const tiles: TileBox[] = [];
  for (const el of container.querySelectorAll<HTMLElement>("[data-node-id]")) {
    if (el.closest("[data-drop-container]") !== container) continue;
    const parent = el.parentElement;
    let clip = clips.get(parent);
    if (!clip) {
      clip = clipBoxOf(parent);
      clips.set(parent, clip);
    }
    const rect = el.getBoundingClientRect();
    const visible =
      Math.min(rect.right, clip.right) > Math.max(rect.left, clip.left) &&
      Math.min(rect.bottom, clip.bottom) > Math.max(rect.top, clip.top);
    if (visible) tiles.push({ el, rect });
  }
  return tiles;
}

function rowsOf(tiles: TileBox[]): TileRow[] {
  const sorted = [...tiles].sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
  const rows: TileRow[] = [];
  for (const tile of sorted) {
    const current = rows[rows.length - 1];
    if (current && Math.abs(tile.rect.top - current.top) <= 1) {
      current.tiles.push(tile);
      current.bottom = Math.max(current.bottom, tile.rect.bottom);
    } else {
      rows.push({ top: tile.rect.top, bottom: tile.rect.bottom, tiles: [tile] });
    }
  }
  return rows;
}

function reorderTarget(container: HTMLElement, x: number, y: number): DropTarget {
  const parentId = container.dataset.dropContainer as string;
  const append: DropTarget = { kind: "reorder", parentId, overId: null, side: "after" };
  const rows = rowsOf(visibleTiles(container));
  const lastRow = rows[rows.length - 1];
  if (!lastRow || y > lastRow.bottom) return append;

  // In the top padding or a row gap, fall back to the vertically nearest visible row.
  let bestRow: TileRow | null = null;
  let bestRowDistance = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    const distance = y < row.top ? row.top - y : y > row.bottom ? y - row.bottom : 0;
    if (distance < bestRowDistance) {
      bestRow = row;
      bestRowDistance = distance;
    }
  }
  if (!bestRow) return append;

  let best: TileBox | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const tile of bestRow.tiles) {
    const distance = Math.abs(x - (tile.rect.left + tile.rect.width / 2));
    if (distance < bestDistance) {
      best = tile;
      bestDistance = distance;
    }
  }
  const overId = best?.el.dataset.nodeId;
  if (!best || !overId) return append;
  return {
    kind: "reorder",
    parentId,
    overId,
    side: x < best.rect.left + best.rect.width / 2 ? "before" : "after",
  };
}

function hitTest(x: number, y: number, ids: string[]): DropTarget | null {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;

  const folderDrop = el.closest<HTMLElement>("[data-drop-folder]");
  if (folderDrop) {
    const target: DropTarget = { kind: "into", folderId: folderDrop.dataset.dropFolder as string };
    return isValidDrop(ids, target) ? target : null;
  }

  const container = el.closest<HTMLElement>("[data-drop-container]");
  if (!container) return null;

  const tile = el.closest<HTMLElement>("[data-node-id]");
  const tileId = tile?.dataset.nodeId;
  if (tile && tileId && tile.dataset.kind === "folder" && !ids.includes(tileId)) {
    const icon = tile.querySelector(".tile-icon")?.getBoundingClientRect();
    if (icon) {
      const dx = icon.width * INTO_INSET;
      const dy = icon.height * INTO_INSET;
      const inside =
        x >= icon.left + dx && x <= icon.right - dx && y >= icon.top + dy && y <= icon.bottom - dy;
      const into: DropTarget = { kind: "into", folderId: tileId };
      if (inside && isValidDrop(ids, into)) return into;
    }
  }

  const target = reorderTarget(container, x, y);
  return isValidDrop(ids, target) ? target : null;
}

function finish() {
  useDragStore.setState({ active: false, ids: [], target: null });
  document.body.classList.remove("is-dragging");
}

function scrollContainer(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".main");
}

/**
 * Scroll speed for a pointer at `y` (CSS px/s): negative near the top edge of `.main`,
 * positive near the bottom edge, zero outside both zones or at a scroll limit.
 */
function autoScrollSpeed(main: HTMLElement, y: number): number {
  const rect = main.getBoundingClientRect();
  if (y < rect.top || y > rect.bottom) return 0;
  const fromTop = y - rect.top;
  const fromBottom = rect.bottom - y;
  let direction = 0;
  let depth = 0;
  if (fromTop < AUTO_SCROLL_EDGE) {
    direction = -1;
    depth = 1 - fromTop / AUTO_SCROLL_EDGE;
  } else if (fromBottom < AUTO_SCROLL_EDGE) {
    direction = 1;
    depth = 1 - fromBottom / AUTO_SCROLL_EDGE;
  }
  if (direction === 0) return 0;
  if (direction < 0 && main.scrollTop <= 0) return 0;
  if (direction > 0 && main.scrollTop >= main.scrollHeight - main.clientHeight) return 0;
  const speed = Math.max(
    AUTO_SCROLL_MIN_SPEED,
    Math.min(AUTO_SCROLL_MAX_SPEED, depth * AUTO_SCROLL_MAX_SPEED),
  );
  return direction * speed;
}

/** Wire to `onPointerDown` of a tile; turns into a drag after a few pixels of movement. */
export function beginTilePointer(event: ReactPointerEvent, nodeId: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
  if (useDragStore.getState().active || isMarqueeActive()) return;
  activeSessionCleanup?.();
  cancelPendingReleaseSuppression();
  const pointerId = event.pointerId;
  const startX = event.clientX;
  const startY = event.clientY;
  let dragging = false;
  let lastX = startX;
  let lastY = startY;
  let autoScrollFrame: number | null = null;
  let frame: number | null = null;

  const stopAutoScroll = () => {
    if (autoScrollFrame !== null) {
      cancelAnimationFrame(autoScrollFrame);
      autoScrollFrame = null;
    }
  };

  const cancelFrame = () => {
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
  };

  const updateTarget = () => {
    const { ids } = useDragStore.getState();
    useDragStore.setState({
      x: lastX,
      y: lastY,
      target: hitTest(lastX, lastY, ids),
    });
  };

  const updateAutoScroll = () => {
    const main = scrollContainer();
    if (!main || autoScrollSpeed(main, lastY) === 0) {
      stopAutoScroll();
      return;
    }
    if (autoScrollFrame !== null) return;
    let previous: number | null = null;
    let carry = 0;
    const step = (now: number) => {
      autoScrollFrame = null;
      if (!dragging) return;
      const scroller = scrollContainer();
      if (!scroller) return;
      const speed = autoScrollSpeed(scroller, lastY);
      if (speed === 0) return;
      // rAF timestamps can predate the scheduling call; use one nominal frame for the first tick.
      const elapsed = previous === null ? 1000 / 60 : Math.min(50, Math.max(0, now - previous));
      previous = now;
      // Accumulate sub-pixel deltas so high-refresh (240+ Hz) displays at DPR 1 do not stall.
      carry += (speed * elapsed) / 1000;
      const whole = Math.trunc(carry);
      if (whole !== 0) {
        carry -= whole;
        scroller.scrollTop += whole;
        // The pointer stayed put, but the grid moved under it.
        updateTarget();
      }
      if (autoScrollSpeed(scroller, lastY) === 0) return;
      autoScrollFrame = requestAnimationFrame(step);
    };
    autoScrollFrame = requestAnimationFrame(step);
  };

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    if (!dragging) {
      if (isMarqueeActive()) {
        cleanup();
        return;
      }
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
      dragging = true;
      const selected = visibleSelection();
      const ids = selected.includes(nodeId)
        ? orderIds(useBookmarksStore.getState().index, selected)
        : [nodeId];
      useDragStore.setState({ active: true, ids });
      useUiStore.getState().closeMenu();
      document.body.classList.add("is-dragging");
    }
    lastX = ev.clientX;
    lastY = ev.clientY;
    useDragStore.setState({ x: lastX, y: lastY });
    updateAutoScroll();
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (dragging) updateTarget();
    });
  };

  const cleanup = () => {
    if (activeSessionCleanup === cleanup) activeSessionCleanup = null;
    stopAutoScroll();
    cancelFrame();
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onPointerCancel);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", onCancel);
  };

  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    cleanup();
    if (!dragging) return;
    suppressClickUntilAfterUp();
    const { ids } = useDragStore.getState();
    // Re-hit-test at release: scrolling or a fast flick before the next frame leaves the last target stale.
    const target = hitTest(ev.clientX, ev.clientY, ids);
    useDragStore.setState({ x: ev.clientX, y: ev.clientY, target });
    finish();
    if (target) void dropNodes(ids, target);
  };

  const onCancel = () => {
    cleanup();
    if (dragging) finish();
  };

  const onPointerCancel = (ev: PointerEvent) => {
    if (isForeignPointerCancel(ev, pointerId)) return;
    onCancel();
  };

  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape" || !dragging) return;
    ev.preventDefault();
    ev.stopPropagation();
    onCancel();
    suppressClickOnNextRelease(pointerId);
  };

  activeSessionCleanup = cleanup;
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onPointerCancel);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", onCancel);
}

/** Per-tile drop indicator as a primitive so only affected tiles re-render. */
export function useDropIndicator(nodeId: string): "into" | "before" | "after" | null {
  return useDragStore((s) => {
    const t = s.target;
    if (!s.active || !t) return null;
    if (t.kind === "into") return t.folderId === nodeId ? "into" : null;
    return t.overId === nodeId ? t.side : null;
  });
}

export function useIsDragged(nodeId: string): boolean {
  return useDragStore((s) => s.active && s.ids.includes(nodeId));
}
