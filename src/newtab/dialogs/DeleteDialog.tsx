import { deleteNodes } from "#app/newtab/actions";
import { Dialog } from "#app/newtab/dialogs/Dialog";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import type { BookmarkNode } from "#app/platform/types";

function countBookmarks(node: BookmarkNode): number {
  if (node.url !== undefined) return 1;
  return (node.children ?? []).reduce((sum, child) => sum + countBookmarks(child), 0);
}

export function DeleteDialog({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const index = useBookmarksStore((s) => s.index);
  const nodes = ids.map((id) => index.get(id)).filter((n): n is BookmarkNode => n !== undefined);
  const first = nodes[0];
  const folders = nodes.filter((n) => n.url === undefined);
  const nested = folders.reduce((sum, f) => sum + countBookmarks(f), 0);

  const title =
    nodes.length === 1 && first
      ? `Delete “${first.title || first.url}”?`
      : `Delete ${nodes.length} items?`;

  return (
    <Dialog
      title={title}
      submitLabel="Delete"
      danger
      onSubmit={() => {
        onClose();
        void deleteNodes(nodes.map((n) => n.id));
      }}
      onClose={onClose}
      testId="delete-dialog"
    >
      {nodes.length > 1 && (
        <ul className="dialog-list">
          {nodes.slice(0, 6).map((n) => (
            <li key={n.id}>{n.title || n.url}</li>
          ))}
          {nodes.length > 6 && <li>…and {nodes.length - 6} more</li>}
        </ul>
      )}
      <p className="dialog-text">
        {folders.length > 0 && nested > 0
          ? `This also deletes ${nested} bookmark${nested === 1 ? "" : "s"} inside ${folders.length === 1 ? "the folder" : "these folders"}. `
          : ""}
        This can't be undone.
      </p>
    </Dialog>
  );
}
