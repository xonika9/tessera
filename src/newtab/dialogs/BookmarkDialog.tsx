import { useEffect, useRef, useState } from "react";
import { Input } from "#app/components/ui/input";
import { recordEdit } from "#app/newtab/actions";
import { Dialog, Field } from "#app/newtab/dialogs/Dialog";
import { restoreFocus } from "#app/newtab/focus";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { type DialogState, useUiStore } from "#app/newtab/state/ui-store";
import { getPlatform } from "#app/platform/index";
import { describeSaveError } from "#app/shared/errors";
import { getDomainStem, isBookmarklet, normalizeUrl } from "#app/shared/url";

type Props = { dialog: Extract<DialogState, { kind: "bookmark" }>; onClose: () => void };

export function BookmarkDialog({ dialog, onClose }: Props) {
  const existing = useBookmarksStore((s) =>
    dialog.mode === "edit" ? s.index.get(dialog.id) : undefined,
  );
  const closeDialogIf = useUiStore((s) => s.closeDialogIf);
  const [title, setTitle] = useState(existing?.title ?? "");
  const [url, setUrl] = useState(existing?.url ?? "");
  const [error, setError] = useState<string | null>(null);
  const opener = useRef(document.activeElement);
  const missing = dialog.mode === "edit" && existing === undefined;
  const t = useT();

  // The bookmark was deleted or moved away in another window: close this dialog instance
  // (not a newer one) and put focus somewhere usable.
  useEffect(() => {
    if (!missing) return;
    closeDialogIf(dialog);
    restoreFocus(opener.current, '[data-testid="search-button"], [data-node-id]');
  }, [missing, dialog, closeDialogIf]);
  if (missing) return null;

  const submit = async () => {
    // An untouched bookmarklet is kept verbatim so it can be renamed; new or edited ones are rejected.
    const keptBookmarklet = url === existing?.url && isBookmarklet(url);
    const normalized = keptBookmarklet ? url : normalizeUrl(url);
    if (!normalized) {
      setError(t("bookmark.invalidUrl"));
      return;
    }
    if (!keptBookmarklet && isBookmarklet(normalized)) {
      setError(t("bookmark.bookmarkletUnsupported"));
      return;
    }
    const finalTitle = title.trim() || getDomainStem(normalized);
    const { bookmarks } = getPlatform();
    try {
      if (dialog.mode === "add") {
        await bookmarks.create({ parentId: dialog.parentId, title: finalTitle, url: normalized });
      } else {
        await bookmarks.update(dialog.id, { title: finalTitle, url: normalized });
        if (existing && (existing.title !== finalTitle || existing.url !== normalized))
          recordEdit(dialog.id, { title: existing.title, url: existing.url }, finalTitle);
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
      title={t(dialog.mode === "add" ? "bookmark.addTitle" : "bookmark.editTitle")}
      submitLabel={t(dialog.mode === "add" ? "dialog.add" : "dialog.save")}
      onSubmit={submit}
      onClose={onClose}
      testId="bookmark-dialog"
    >
      <Field label={t("dialog.name")}>
        {(id) => (
          <Input
            id={id}
            name="title"
            value={title}
            placeholder={t("bookmark.namePlaceholder")}
            onChange={(e) => setTitle(e.target.value)}
          />
        )}
      </Field>
      <Field label={t("dialog.url")} error={error}>
        {(id) => (
          <Input
            id={id}
            name="url"
            value={url}
            placeholder="https://example.com"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setUrl(e.target.value);
              setError(null);
            }}
          />
        )}
      </Field>
    </Dialog>
  );
}
