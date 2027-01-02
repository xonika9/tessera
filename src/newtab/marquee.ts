import type { PointerEvent as ReactPointerEvent } from "react";
import { create } from "zustand";
import { registerMarqueeActiveCheck, useDragStore } from "#app/newtab/dnd/drag-controller";
import { useUiStore } from "#app/newtab/state/ui-store";

export interface MarqueeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const useMarqueeStore = create<{ rect: MarqueeRect | null }>(() => ({ rect: null }));

let activeMarqueeAbort: (() => void) | null = null;

registerMarqueeActiveCheck(() => useMarqueeStore.getState().rect !== null);

const INTERACTIVE_SELECTOR =
  'button, input, textarea, select, option, a[href], summary, [role="button"], [contenteditable="true"]';

const intersects = (a: MarqueeRect, b: MarqueeRect) =>
  a.left < b.left + b.width &&
  a.left + a.width > b.left &&
  a.top < b.top + b.height &&
  a.top + a.height > b.top;

/**
 * Rubber-band selection on the empty area of `container`. A plain click on the
 * background clears the selection; Cmd/Ctrl/Shift keep the existing one.
 */
export function beginMarquee(event: ReactPointerEvent<HTMLElement>) {
  if (event.button !== 0) return;
  if (useDragStore.getState().active || useMarqueeStore.getState().rect !== null) return;
  const target = event.target as Element;
  if (target.closest("[data-node-id]") || target.closest(INTERACTIVE_SELECTOR)) return;
  const container = event.currentTarget;
  const containerRect = container.getBoundingClientRect();
  const onScrollbar = event.clientX >= containerRect.left + container.clientWidth;
  if (onScrollbar) return;

  activeMarqueeAbort?.();
  const pointerId = event.pointerId;

  const ui = useUiStore.getState();
  const initialSelection = ui.selection.ids;
  const additive = event.metaKey || event.ctrlKey || event.shiftKey;
  const base = additive ? initialSelection : [];

  // Positions are kept in the container's scrollable content space so scrolling can
  // recompute both the overlay and the hit tiles without moving the pointer.
  const contentPoint = (clientX: number, clientY: number) => {
    const rect = container.getBoundingClientRect();
    return {
      x: clientX - rect.left + container.scrollLeft,
      y: clientY - rect.top + container.scrollTop,
    };
  };
  const contentRect = (el: Element): MarqueeRect => {
    const rect = el.getBoundingClientRect();
    const origin = container.getBoundingClientRect();
    return {
      left: rect.left - origin.left + container.scrollLeft,
      top: rect.top - origin.top + container.scrollTop,
      width: rect.width,
      height: rect.height,
    };
  };

  const tiles = [...container.querySelectorAll<HTMLElement>("[data-node-id]")].map((el) => ({
    id: el.dataset.nodeId as string,
    rect: contentRect(el),
  }));
  const anchor = contentPoint(event.clientX, event.clientY);
  const startClient = { x: event.clientX, y: event.clientY };
  let pointer = startClient;
  let moved = false;
  let lastSelectedHitKey: string | null = null;
  let done = false;

  const update = () => {
    const end = contentPoint(pointer.x, pointer.y);
    const rect: MarqueeRect = {
      left: Math.min(anchor.x, end.x),
      top: Math.min(anchor.y, end.y),
      width: Math.abs(end.x - anchor.x),
      height: Math.abs(end.y - anchor.y),
    };
    const origin = container.getBoundingClientRect();
    // The overlay is fixed to the viewport, so translate the content rect back for display.
    useMarqueeStore.setState({
      rect: {
        left: rect.left + origin.left - container.scrollLeft,
        top: rect.top + origin.top - container.scrollTop,
        width: rect.width,
        height: rect.height,
      },
    });
    const hits = tiles.filter((t) => intersects(t.rect, rect)).map((t) => t.id);
    // Re-select only when the covered tiles change, not on every pointer move.
    const key = hits.join(" ");
    if (key === lastSelectedHitKey) return;
    lastSelectedHitKey = key;
    ui.select([...new Set([...base, ...hits])]);
  };

  const onMove = (ev: PointerEvent) => {
    if (done || ev.pointerId !== pointerId) return;
    if (!moved) {
      if (useDragStore.getState().active) {
        abortPending();
        return;
      }
      if (Math.hypot(ev.clientX - startClient.x, ev.clientY - startClient.y) < 4) return;
    }
    moved = true;
    pointer = { x: ev.clientX, y: ev.clientY };
    update();
  };

  const onScroll = () => {
    if (!done && moved) update();
  };

  function detach() {
    if (activeMarqueeAbort === abortPending) activeMarqueeAbort = null;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onPointerCancel);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", cancel);
    container.removeEventListener("scroll", onScroll);
  }

  function abortPending() {
    if (done) return;
    done = true;
    detach();
  }

  function cancel() {
    if (done) return;
    done = true;
    detach();
    useMarqueeStore.setState({ rect: null });
    ui.select([...initialSelection]);
  }

  function onPointerCancel(ev: PointerEvent) {
    // Synthetic `new PointerEvent("pointercancel")` defaults to `pointerId === 0`; treat it as wildcard.
    if (ev.pointerId !== pointerId && !(ev.pointerId === 0 && !ev.isTrusted)) return;
    cancel();
  }

  function onKey(ev: KeyboardEvent) {
    if (ev.key !== "Escape" || done) return;
    ev.preventDefault();
    ev.stopPropagation();
    cancel();
  }

  function onUp(ev: PointerEvent) {
    if (done || ev.pointerId !== pointerId) return;
    done = true;
    detach();
    if (moved) useMarqueeStore.setState({ rect: null });
    else if (!additive) ui.clearSelection();
  }

  activeMarqueeAbort = abortPending;
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onPointerCancel);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", cancel);
  container.addEventListener("scroll", onScroll, { passive: true });
}
