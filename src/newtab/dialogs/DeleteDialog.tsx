import { deleteNodes } from "#app/newtab/actions";
import { Dialog } from "#app/newtab/dialogs/Dialog";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import type { BookmarkNode } from "#app/platform/types";
import { isFolder } from "#app/shared/tree";

function countBookmarks(node: BookmarkNode): number {
  if (node.url !== undefined) return 1;
  return (node.children ?? []).reduce((sum, child) => sum + countBookmarks(child), 0);
}

export function DeleteDialog({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const index = useBookmarksStore((s) => s.index);
  const nodes = ids.map((id) => index.get(id)).filter((n): n is BookmarkNode => n !== undefined);
  const first = nodes[0];
  const folders = nodes.filter(isFolder);
  const nested = folders.reduce((sum, f) => sum + countBookmarks(f), 0);

  const t = useT();
  const title =
    nodes.length === 1 && first
      ? t("delete.titleOne", { title: first.title || first.url || "" })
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
              {n.title || n.url}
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
