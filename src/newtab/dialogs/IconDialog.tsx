import { ImageUp, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "#app/components/ui/button";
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
      <div className="flex items-center gap-5">
        <div className="flex shrink-0 [--bookmark-icon-size:80px] items-center justify-center rounded-xl bg-muted p-3">
          <BookmarkIcon node={{ ...node, url }} iconSize={80} />
        </div>
        <div className="flex min-w-0 flex-col items-start gap-2">
          <p className="text-muted-foreground">
            {t(custom ? "icon.usingCustom" : "icon.usingFavicon")}
          </p>
          <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
            <ImageUp data-icon="inline-start" aria-hidden />
            {t("icon.choose")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              void deleteCustomIcon(id);
              void refreshFaviconVisual(url);
            }}
          >
            <RotateCcw data-icon="inline-start" aria-hidden />
            {t(custom ? "icon.reset" : "icon.refresh")}
          </Button>
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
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
