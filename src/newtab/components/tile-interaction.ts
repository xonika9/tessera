import type { MouseEvent, PointerEvent } from "react";
import {
  beginTilePointer,
  consumeSuppressedClick,
  useDropIndicator,
  useIsDragged,
} from "#app/newtab/dnd/drag-controller";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useUiStore } from "#app/newtab/state/ui-store";
import type { BookmarkNode } from "#app/platform/types";

/**
 * Shared click/selection/drag wiring for bookmark and folder tiles.
 * Returns `true` from `handleClick` when the click was consumed (selection, drag end).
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
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault();
      ui.toggleSelect(node.id);
      return true;
    }
    if (event.shiftKey) {
      event.preventDefault();
      const { index } = useBookmarksStore.getState();
      const siblings = (index.get(node.parentId ?? "")?.children ?? []).map((c) => c.id);
      ui.rangeSelect(siblings, node.id, false);
      return true;
    }
    ui.clearSelection();
    return false;
  };

  const onPointerDown = (event: PointerEvent) => beginTilePointer(event, node.id);

  return { className, selected, handleClick, onPointerDown };
}
