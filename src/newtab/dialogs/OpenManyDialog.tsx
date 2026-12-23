import { openUrls } from "#app/newtab/actions";
import { Dialog } from "#app/newtab/dialogs/Dialog";
import { useT } from "#app/newtab/i18n";
import type { OpenManyTarget } from "#app/platform/types";

/** Confirms opening many pages at once (menu "Open all …" on a big folder). */
export function OpenManyDialog({
  urls,
  target,
  onClose,
}: {
  urls: string[];
  target: OpenManyTarget;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog
      title={t("openMany.title", { count: urls.length })}
      submitLabel={t("dialog.open")}
      initialFocus="cancel"
      onSubmit={() => {
        onClose();
        void openUrls(urls, target);
      }}
      onClose={onClose}
      testId="open-many-dialog"
    >
      <p className="text-muted-foreground">{t("openMany.body")}</p>
    </Dialog>
  );
}
