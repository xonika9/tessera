import type { MouseEvent, PointerEvent } from "react";
import {
  beginTilePointer,
  consumeSuppressedClick,
  useDropIndicator,
  useIsDragged,
} from "#app/newtab/dnd/drag-controller";
import { openBookmark } from "#app/newtab/open-bookmark";
import { useUiStore } from "#app/newtab/state/ui-store";
import type { BookmarkNode } from "#app/platform/types";

export type TileVariant = "grid" | "dock";

/**
 * Shared click/selection/drag wiring for bookmark and folder tiles.
 * `Shift+Click` toggles selection; `handleClick` returns `true` when the click was consumed
 * (selection, drag end). `Cmd/Ctrl+Click` falls through so callers open a background tab.
 * A middle click opens `backgroundUrl()` in a background tab and notifies `onMiddleClick`.
 */
export function useTileInteraction(
  node: BookmarkNode,
  backgroundUrl: () => string,
  onMiddleClick?: () => void,
) {
  const selected = useUiStore((s) => s.selection.ids.includes(node.id));
  const cut = useUiStore((s) => s.clipboard?.mode === "cut" && s.clipboard.ids.includes(node.id));
  const dragged = useIsDragged(node.id);
  const drop = useDropIndicator(node.id);

  const className = [
    selected && "tile--selected",
    cut && "tile--cut",
    dragged && "tile--dragged",
    drop && `tile--drop-${drop}`,
  ]
    .filter(Boolean)
    .join(" ");

  const handleClick = (event: MouseEvent): boolean => {
    if (consumeSuppressedClick()) {
      event.preventDefault();
      return true;
    }
    const ui = useUiStore.getState();
    if (event.shiftKey) {
      event.preventDefault();
      ui.toggleSelect(node.id);
      return true;
    }
    ui.clearSelection();
    return false;
  };

  const onPointerDown = (event: PointerEvent) => beginTilePointer(event, node.id);

  const onAuxClick = (event: MouseEvent) => {
    if (event.button !== 1) return;
    onMiddleClick?.();
    openBookmark(backgroundUrl(), event);
  };

  // Suppress middle-click autoscroll so the aux click reaches the tile.
  const onMouseDown = (event: MouseEvent) => {
    if (event.button === 1) event.preventDefault();
  };

  return { className, selected, handleClick, onPointerDown, onAuxClick, onMouseDown };
}
