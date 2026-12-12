import type { PointerEvent as ReactPointerEvent } from "react";
import { create } from "zustand";
import { type DropTarget, dropNodes, isValidDrop } from "#app/newtab/actions";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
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

let suppressClick = false;

/** True (once) for the click that the browser fires right after a drag ends. */
export function consumeSuppressedClick(): boolean {
  const value = suppressClick;
  suppressClick = false;
  return value;
}

/** Swallows the click fired by the current pointer release, but nothing after it. */
function suppressClickUntilAfterUp() {
  suppressClick = true;
  setTimeout(() => {
    suppressClick = false;
  }, 0);
}

function orderIds(ids: string[]): string[] {
  const { index } = useBookmarksStore.getState();
  return [...ids].sort((a, b) => {
    const na = index.get(a);
    const nb = index.get(b);
    if (na?.parentId !== nb?.parentId) return 0;
    return (na?.index ?? 0) - (nb?.index ?? 0);
  });
}

function reorderTarget(container: HTMLElement, x: number, y: number): DropTarget {
  const parentId = container.dataset.dropContainer as string;
  const tiles = [...container.querySelectorAll<HTMLElement>("[data-node-id]")].filter(
    (el) => el.closest("[data-drop-container]") === container,
  );
  let best: { el: HTMLElement; distance: number } | null = null;
  for (const el of tiles) {
    const rect = el.getBoundingClientRect();
    if (y < rect.top || y > rect.bottom) continue;
    const distance = Math.abs(x - (rect.left + rect.width / 2));
    if (!best || distance < best.distance) best = { el, distance };
  }
  if (!best) return { kind: "reorder", parentId, overId: null, side: "after" };
  const rect = best.el.getBoundingClientRect();
  return {
    kind: "reorder",
    parentId,
    overId: best.el.dataset.nodeId as string,
    side: x < rect.left + rect.width / 2 ? "before" : "after",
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

/** Wire to `onPointerDown` of a tile; turns into a drag after a few pixels of movement. */
export function beginTilePointer(event: ReactPointerEvent, nodeId: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const startX = event.clientX;
  const startY = event.clientY;
  let dragging = false;

  const onMove = (ev: PointerEvent) => {
    if (!dragging) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
      dragging = true;
      const selected = useUiStore.getState().selection.ids;
      const ids = selected.includes(nodeId) ? orderIds(selected) : [nodeId];
      useDragStore.setState({ active: true, ids });
      useUiStore.getState().closeMenu();
      document.body.classList.add("is-dragging");
    }
    const { ids } = useDragStore.getState();
    useDragStore.setState({
      x: ev.clientX,
      y: ev.clientY,
      target: hitTest(ev.clientX, ev.clientY, ids),
    });
  };

  const cleanup = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", onCancel);
  };

  const onUp = () => {
    cleanup();
    if (!dragging) return;
    suppressClickUntilAfterUp();
    const { ids, target } = useDragStore.getState();
    finish();
    if (target) void dropNodes(ids, target);
  };

  const onCancel = () => {
    cleanup();
    if (dragging) finish();
  };

  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape" || !dragging) return;
    ev.preventDefault();
    ev.stopPropagation();
    onCancel();
    // The button is still down: swallow the click its release may fire, then forget it.
    suppressClick = true;
    window.addEventListener("pointerup", suppressClickUntilAfterUp, { once: true });
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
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
