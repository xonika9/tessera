import { useRef, useState } from "react";
import { BookmarkIcon } from "#app/newtab/components/BookmarkTile";
import { Dialog } from "#app/newtab/dialogs/Dialog";
import { deleteCustomIcon, setCustomIcon, useCustomIcon } from "#app/newtab/favicon/custom-icons";
import { refreshFaviconVisual } from "#app/newtab/favicon/favicon-visual";
import { useT } from "#app/newtab/i18n";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { getDomainStem } from "#app/shared/url";

const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function IconDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const node = useBookmarksStore((s) => s.index.get(id));
  const custom = useCustomIcon(id);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useT();

  if (!node?.url) return null;
  const url = node.url;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > MAX_FILE_BYTES) {
      setError(t("icon.tooLarge"));
      return;
    }
    try {
      setError(null);
      await setCustomIcon(id, file);
    } catch {
      setError(t("icon.unreadable"));
    }
  };

  return (
    <Dialog
      title={t("icon.title", { title: node.title || getDomainStem(url) })}
      cancelLabel={t("dialog.done")}
      hideSubmit
      onClose={onClose}
      testId="icon-dialog"
    >
      <div className="icon-dialog">
        <div className="icon-dialog-preview">
          <BookmarkIcon node={{ ...node, url }} iconSize={80} />
        </div>
        <div className="icon-dialog-actions">
          <p className="dialog-text">{t(custom ? "icon.usingCustom" : "icon.usingFavicon")}</p>
          <button
            type="button"
            className="dialog-button dialog-button--outline"
            onClick={() => fileRef.current?.click()}
          >
            {t("icon.choose")}
          </button>
          <button
            type="button"
            className="dialog-button dialog-button--outline"
            onClick={() => {
              void deleteCustomIcon(id);
              void refreshFaviconVisual(url);
            }}
          >
            {t(custom ? "icon.reset" : "icon.refresh")}
          </button>
          {error && <span className="dialog-error">{error}</span>}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            data-testid="icon-file-input"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>
    </Dialog>
  );
}
