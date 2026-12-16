import { useDragStore } from "#app/newtab/dnd/drag-controller";
import { useT } from "#app/newtab/i18n";
import { useMarqueeStore } from "#app/newtab/marquee";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { displayFolderTitle } from "#app/shared/tree";

export function Marquee() {
  const rect = useMarqueeStore((s) => s.rect);
  if (!rect) return null;
  return <div className="marquee" data-testid="marquee" style={rect} />;
}

/** Floating label that follows the pointer while dragging tiles. */
export function DragGhost() {
  const active = useDragStore((s) => s.active);
  const x = useDragStore((s) => s.x);
  const y = useDragStore((s) => s.y);
  const ids = useDragStore((s) => s.ids);
  const first = useBookmarksStore((s) => s.index.get(ids[0] ?? ""));
  const t = useT();
  if (!active || !first) return null;
  const title =
    first.url === undefined
      ? displayFolderTitle(first.title, t("folder.untitled"))
      : first.title || first.url;
  return (
    <div className="drag-ghost" data-testid="drag-ghost" style={{ left: x + 14, top: y + 14 }}>
      <span className="drag-ghost-title">{title}</span>
      {ids.length > 1 && <span className="drag-ghost-count">{ids.length}</span>}
    </div>
  );
}
