import { useState } from "react";
import { Dialog, Field } from "#app/newtab/dialogs/Dialog";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import type { DialogState } from "#app/newtab/state/ui-store";
import { getPlatform } from "#app/platform/index";

type Props = { dialog: Extract<DialogState, { kind: "folder" }>; onClose: () => void };

export function FolderDialog({ dialog, onClose }: Props) {
  const existing = useBookmarksStore((s) =>
    dialog.mode === "edit" ? s.index.get(dialog.id) : undefined,
  );
  const t = useT();
  const [title, setTitle] = useState(existing?.title ?? t("folder.defaultName"));
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const name = title.trim();
    if (!name) {
      setError(t("folder.nameRequired"));
      return;
    }
    const { bookmarks } = getPlatform();
    if (dialog.mode === "add") await bookmarks.create({ parentId: dialog.parentId, title: name });
    else await bookmarks.update(dialog.id, { title: name });
    onClose();
  };

  return (
    <Dialog
      title={t(dialog.mode === "add" ? "folder.addTitle" : "folder.renameTitle")}
      submitLabel={t(dialog.mode === "add" ? "dialog.add" : "dialog.save")}
      onSubmit={() => void submit()}
      onClose={onClose}
      testId="folder-dialog"
    >
      <Field label={t("dialog.name")} error={error}>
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
