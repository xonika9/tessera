import { useState } from "react";
import { Dialog, Field } from "#app/newtab/dialogs/Dialog";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import type { DialogState } from "#app/newtab/state/ui-store";
import { getPlatform } from "#app/platform/index";

type Props = { dialog: Extract<DialogState, { kind: "folder" }>; onClose: () => void };

export function FolderDialog({ dialog, onClose }: Props) {
  const existing = useBookmarksStore((s) =>
    dialog.mode === "edit" ? s.index.get(dialog.id) : undefined,
  );
  const [title, setTitle] = useState(existing?.title ?? "New folder");
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const name = title.trim();
    if (!name) {
      setError("Enter a folder name");
      return;
    }
    const { bookmarks } = getPlatform();
    if (dialog.mode === "add") await bookmarks.create({ parentId: dialog.parentId, title: name });
    else await bookmarks.update(dialog.id, { title: name });
    onClose();
  };

  return (
    <Dialog
      title={dialog.mode === "add" ? "Add folder" : "Rename folder"}
      submitLabel={dialog.mode === "add" ? "Add" : "Save"}
      onSubmit={() => void submit()}
      onClose={onClose}
      testId="folder-dialog"
    >
      <Field label="Name" error={error}>
        <input
          className="dialog-input"
          name="title"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setError(null);
          }}
        />
      </Field>
    </Dialog>
  );
}
