import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { create } from "zustand";
import { useUiStore } from "#app/newtab/state/ui-store";

/** Opens the matching context menu for a tile or the empty area of a container. */
export function openContextMenu(event: ReactMouseEvent, folderId: string) {
  event.preventDefault();
  const ui = useUiStore.getState();
  const tile = (event.target as Element).closest<HTMLElement>("[data-node-id]");
  const id = tile?.dataset.nodeId;
  if (!tile || !id) {
    ui.openMenu({ kind: "empty", x: event.clientX, y: event.clientY, folderId });
    return;
  }
  let ids = ui.selection.ids;
  if (!ids.includes(id)) {
    ids = [id];
    ui.select(ids);
  }
  ui.openMenu({
    kind: tile.dataset.kind === "folder" ? "folder" : "bookmark",
    x: event.clientX,
    y: event.clientY,
    ids,
    targetId: id,
  });
}

export interface MarqueeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const useMarqueeStore = create<{ rect: MarqueeRect | null }>(() => ({ rect: null }));

const intersects = (a: DOMRect, b: MarqueeRect) =>
  a.left < b.left + b.width && a.right > b.left && a.top < b.top + b.height && a.bottom > b.top;

/**
 * Rubber-band selection on the empty area of `container`. A plain click on the
 * background clears the selection; Cmd/Ctrl/Shift keep the existing one.
 */
export function beginMarquee(event: ReactPointerEvent<HTMLElement>) {
  if (event.button !== 0) return;
  const target = event.target as Element;
  if (target.closest("[data-node-id]")) return;
  const container = event.currentTarget;
  // Ignore presses on the scrollbar gutter.
  if (event.clientX >= container.getBoundingClientRect().left + container.clientWidth) return;

  const ui = useUiStore.getState();
  const additive = event.metaKey || event.ctrlKey || event.shiftKey;
  const base = additive ? ui.selection.ids : [];
  const tiles = [...container.querySelectorAll<HTMLElement>("[data-node-id]")].map((el) => ({
    id: el.dataset.nodeId as string,
    rect: el.getBoundingClientRect(),
  }));
  const startX = event.clientX;
  const startY = event.clientY;
  let moved = false;
  let hitKey: string | null = null;

  const onMove = (ev: PointerEvent) => {
    if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
    moved = true;
    const rect = {
      left: Math.min(startX, ev.clientX),
      top: Math.min(startY, ev.clientY),
      width: Math.abs(ev.clientX - startX),
      height: Math.abs(ev.clientY - startY),
    };
    useMarqueeStore.setState({ rect });
    const hits = tiles.filter((t) => intersects(t.rect, rect)).map((t) => t.id);
    // Re-select only when the covered tiles change, not on every pointer move.
    const key = hits.join(" ");
    if (key === hitKey) return;
    hitKey = key;
    ui.select([...new Set([...base, ...hits])]);
  };

  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    if (moved) useMarqueeStore.setState({ rect: null });
    else if (!additive) ui.clearSelection();
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}

/**
 * Overlays close themselves on Escape; mark that key press as handled so the
 * global shortcuts in `App.tsx` do not also treat it as "go up / clear selection".
 */
export function claimEscape(details: { reason: string; event: Event }) {
  if (details.reason === "escape-key") details.event.preventDefault();
}
