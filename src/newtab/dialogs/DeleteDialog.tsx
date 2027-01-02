import { deleteNodes } from "#app/newtab/actions";
import { Dialog, useCloseIfMissing } from "#app/newtab/dialogs/Dialog";
import { useT } from "#app/newtab/i18n";
import { snapshotDeleted } from "#app/newtab/state/bookmark-history";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import type { DialogState } from "#app/newtab/state/ui-store";
import { countBookmarks, displayNodeTitle, isFolder } from "#app/shared/tree";

type Props = { dialog: Extract<DialogState, { kind: "delete" }>; onClose: () => void };

export function DeleteDialog({ dialog, onClose }: Props) {
  const { ids } = dialog;
  const index = useBookmarksStore((s) => s.index);
  const nodes = snapshotDeleted(index, ids).map((item) => item.node);
  const first = nodes[0];
  const folders = nodes.filter(isFolder);
  const nested = folders.reduce((sum, f) => sum + countBookmarks(f), 0);
  const missing = nodes.length === 0;

  const t = useT();
  useCloseIfMissing(dialog, missing);
  if (missing) return null;

  const untitledTitle = t("folder.untitled");
  const title =
    nodes.length === 1 && first
      ? t("delete.titleOne", { title: displayNodeTitle(first, untitledTitle) })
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
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          {nodes.slice(0, 6).map((n) => (
            <li key={n.id}>
              <span className="block truncate">{displayNodeTitle(n, untitledTitle)}</span>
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
