import {
  bookmarkDialogEntry,
  deleteDialogEntry,
  folderDialogEntry,
  iconDialogEntry,
  moveDialogEntry,
  openManyDialogEntry,
  Preloadable,
  shortcutsDialogEntry,
} from "#app/newtab/lazy-components";
import { type DialogState, useUiStore } from "#app/newtab/state/ui-store";

function ActiveDialog({ dialog, onClose }: { dialog: DialogState; onClose: () => void }) {
  switch (dialog.kind) {
    case "bookmark":
      return (
        <Preloadable
          entry={bookmarkDialogEntry}
          key={`${dialog.mode}:${dialog.mode === "edit" ? dialog.id : dialog.parentId}`}
          dialog={dialog}
          onClose={onClose}
        />
      );
    case "folder":
      return (
        <Preloadable
          entry={folderDialogEntry}
          key={`${dialog.mode}:${dialog.mode === "edit" ? dialog.id : dialog.parentId}`}
          dialog={dialog}
          onClose={onClose}
        />
      );
    case "delete":
      return <Preloadable entry={deleteDialogEntry} ids={dialog.ids} onClose={onClose} />;
    case "icon":
      return (
        <Preloadable entry={iconDialogEntry} key={dialog.id} dialog={dialog} onClose={onClose} />
      );
    case "move":
      return <Preloadable entry={moveDialogEntry} ids={dialog.ids} onClose={onClose} />;
    case "shortcuts":
      return <Preloadable entry={shortcutsDialogEntry} onClose={onClose} />;
    case "open-many":
      return (
        <Preloadable
          entry={openManyDialogEntry}
          urls={dialog.urls}
          target={dialog.target}
          onClose={onClose}
        />
      );
  }
}

export function DialogHost() {
  const dialog = useUiStore((s) => s.dialog);
  const closeDialog = useUiStore((s) => s.closeDialog);
  if (!dialog) return null;
  return <ActiveDialog dialog={dialog} onClose={closeDialog} />;
}
