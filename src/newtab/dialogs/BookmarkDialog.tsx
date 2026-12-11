import { useState } from "react";
import { Dialog, Field } from "#app/newtab/dialogs/Dialog";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import type { DialogState } from "#app/newtab/state/ui-store";
import { getPlatform } from "#app/platform/index";
import { getDomainStem, normalizeUrl } from "#app/shared/url";

type Props = { dialog: Extract<DialogState, { kind: "bookmark" }>; onClose: () => void };

export function BookmarkDialog({ dialog, onClose }: Props) {
  const existing = useBookmarksStore((s) =>
    dialog.mode === "edit" ? s.index.get(dialog.id) : undefined,
  );
  const [title, setTitle] = useState(existing?.title ?? "");
  const [url, setUrl] = useState(existing?.url ?? "");
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const normalized = normalizeUrl(url);
    if (!normalized) {
      setError("Enter a valid URL");
      return;
    }
    const finalTitle = title.trim() || getDomainStem(normalized);
    const { bookmarks } = getPlatform();
    if (dialog.mode === "add") {
      await bookmarks.create({ parentId: dialog.parentId, title: finalTitle, url: normalized });
    } else {
      await bookmarks.update(dialog.id, { title: finalTitle, url: normalized });
    }
    onClose();
  };

  return (
    <Dialog
      title={dialog.mode === "add" ? "Add bookmark" : "Edit bookmark"}
      submitLabel={dialog.mode === "add" ? "Add" : "Save"}
      onSubmit={() => void submit()}
      onClose={onClose}
      testId="bookmark-dialog"
    >
      <Field label="Name">
        <input
          className="dialog-input"
          name="title"
          value={title}
          placeholder="Bookmark name"
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <Field label="URL" error={error}>
        <input
          className="dialog-input"
          name="url"
          value={url}
          placeholder="https://example.com"
          spellCheck={false}
          onChange={(e) => {
            setUrl(e.target.value);
            setError(null);
          }}
        />
      </Field>
    </Dialog>
  );
}
