import type { MouseEvent, PointerEvent } from "react";
import {
  beginTilePointer,
  consumeSuppressedClick,
  useDropIndicator,
  useIsDragged,
} from "#app/newtab/dnd/drag-controller";
import { useUiStore } from "#app/newtab/state/ui-store";
import type { BookmarkNode } from "#app/platform/types";

/**
 * Shared click/selection/drag wiring for bookmark and folder tiles.
 * `Shift+Click` toggles selection; `handleClick` returns `true` when the click was consumed
 * (selection, drag end). `Cmd/Ctrl+Click` falls through so callers open a background tab.
 */
export function useTileInteraction(node: BookmarkNode) {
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

  return { className, selected, handleClick, onPointerDown };
}
