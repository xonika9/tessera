import { lazy, Suspense } from "react";
import { BookmarkDialog } from "#app/newtab/dialogs/BookmarkDialog";
import { DeleteDialog } from "#app/newtab/dialogs/DeleteDialog";
import { FolderDialog } from "#app/newtab/dialogs/FolderDialog";
import { MoveDialog } from "#app/newtab/dialogs/MoveDialog";
import { OpenManyDialog } from "#app/newtab/dialogs/OpenManyDialog";
import { ShortcutsDialog } from "#app/newtab/dialogs/ShortcutsDialog";
import { useUiStore } from "#app/newtab/state/ui-store";

const IconDialog = lazy(() =>
  import("#app/newtab/dialogs/IconDialog").then((module) => ({ default: module.IconDialog })),
);

export function DialogHost() {
  const dialog = useUiStore((s) => s.dialog);
  const closeDialog = useUiStore((s) => s.closeDialog);
  if (!dialog) return null;
  switch (dialog.kind) {
    case "bookmark":
      return (
        <BookmarkDialog
          key={`${dialog.mode}:${dialog.mode === "edit" ? dialog.id : dialog.parentId}`}
          dialog={dialog}
          onClose={closeDialog}
        />
      );
    case "folder":
      return (
        <FolderDialog
          key={`${dialog.mode}:${dialog.mode === "edit" ? dialog.id : dialog.parentId}`}
          dialog={dialog}
          onClose={closeDialog}
        />
      );
    case "delete":
      return <DeleteDialog ids={dialog.ids} onClose={closeDialog} />;
    case "icon":
      return (
        <Suspense fallback={null}>
          <IconDialog key={dialog.id} dialog={dialog} onClose={closeDialog} />
        </Suspense>
      );
    case "move":
      return <MoveDialog ids={dialog.ids} onClose={closeDialog} />;
    case "shortcuts":
      return <ShortcutsDialog onClose={closeDialog} />;
    case "open-many":
      return <OpenManyDialog urls={dialog.urls} target={dialog.target} onClose={closeDialog} />;
  }
}
