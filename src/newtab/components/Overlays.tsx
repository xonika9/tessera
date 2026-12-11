import { useDragStore } from "#app/newtab/dnd/drag-controller";
import { useMarqueeStore } from "#app/newtab/interaction";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";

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
  if (!active || !first) return null;
  return (
    <div className="drag-ghost" data-testid="drag-ghost" style={{ left: x + 14, top: y + 14 }}>
      <span className="drag-ghost-title">{first.title || first.url}</span>
      {ids.length > 1 && <span className="drag-ghost-count">{ids.length}</span>}
    </div>
  );
}
