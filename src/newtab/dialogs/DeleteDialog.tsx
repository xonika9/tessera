import { useEffect } from "react";
import { deleteNodes } from "#app/newtab/actions";
import { Dialog } from "#app/newtab/dialogs/Dialog";
import { useT } from "#app/newtab/i18n";
import { snapshotDeleted } from "#app/newtab/state/bookmark-history";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import type { BookmarkNode } from "#app/platform/types";
import { countBookmarks, displayFolderTitle, isFolder } from "#app/shared/tree";

export function DeleteDialog({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const index = useBookmarksStore((s) => s.index);
  const nodes = snapshotDeleted(index, ids).map((item) => item.node);
  const first = nodes[0];
  const folders = nodes.filter(isFolder);
  const nested = folders.reduce((sum, f) => sum + countBookmarks(f), 0);

  const t = useT();
  useEffect(() => {
    if (nodes.length === 0) onClose();
  }, [nodes.length, onClose]);
  if (nodes.length === 0) return null;

  const nodeTitle = (node: BookmarkNode) =>
    node.url === undefined
      ? displayFolderTitle(node.title, t("folder.untitled"))
      : node.title || node.url;
  const title =
    nodes.length === 1 && first
      ? t("delete.titleOne", { title: nodeTitle(first) })
      : t("delete.titleMany", { count: nodes.length });

  return (
    <Dialog
      title={title}
      submitLabel={t("dialog.delete")}
      danger
      onSubmit={() => {
        onClose();
        void deleteNodes(nodes.map((n) => n.id));
      }}
      onClose={onClose}
      testId="delete-dialog"
    >
      {nodes.length > 1 && (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
          {nodes.slice(0, 6).map((n) => (
            <li key={n.id} className="truncate">
              {nodeTitle(n)}
            </li>
          ))}
          {nodes.length > 6 && <li>{t("delete.more", { count: nodes.length - 6 })}</li>}
        </ul>
      )}
      <p className="text-muted-foreground">
        {folders.length > 0 && nested > 0
          ? t("delete.nested", { count: nested, folders: folders.length })
          : ""}
        {t("delete.irreversible")}
      </p>
    </Dialog>
  );
}
