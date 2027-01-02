import { useState } from "react";
import { Input } from "#app/components/ui/input";
import { recordEdit } from "#app/newtab/actions";
import { Dialog, Field, useCloseIfMissing } from "#app/newtab/dialogs/Dialog";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { type DialogState, useUiStore } from "#app/newtab/state/ui-store";
import { getPlatform } from "#app/platform/index";
import { describeSaveError } from "#app/shared/errors";

type Props = { dialog: Extract<DialogState, { kind: "folder" }>; onClose: () => void };

export function FolderDialog({ dialog, onClose }: Props) {
  const existing = useBookmarksStore((s) =>
    dialog.mode === "edit" ? s.index.get(dialog.id) : undefined,
  );
  const t = useT();
  const [title, setTitle] = useState(existing?.title ?? t("folder.defaultName"));
  const [error, setError] = useState<string | null>(null);
  const missing = dialog.mode === "edit" && existing === undefined;

  useCloseIfMissing(dialog, missing);
  if (missing) return null;

  const submit = async () => {
    const name = title.trim();
    if (!name) {
      setError(t("folder.nameRequired"));
      return;
    }
    const { bookmarks } = getPlatform();
    try {
      if (dialog.mode === "add") await bookmarks.create({ parentId: dialog.parentId, title: name });
      else {
        await bookmarks.update(dialog.id, { title: name });
        if (existing && existing.title !== name)
          recordEdit(dialog.id, { title: existing.title }, name);
      }
    } catch (failure) {
      setError(describeSaveError(failure, t));
      return;
    }
    // The save may finish after this dialog was cancelled and another one opened.
    useUiStore.getState().closeDialogIf(dialog);
  };

  return (
    <Dialog
      title={t(dialog.mode === "add" ? "folder.addTitle" : "folder.renameTitle")}
      submitLabel={t(dialog.mode === "add" ? "dialog.add" : "dialog.save")}
      onSubmit={submit}
      onClose={onClose}
      testId="folder-dialog"
    >
      <Field label={t("dialog.name")} error={error}>
        {(id) => (
          <Input
            id={id}
            name="title"
            value={title}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setTitle(e.target.value);
              setError(null);
            }}
          />
        )}
      </Field>
    </Dialog>
  );
}
