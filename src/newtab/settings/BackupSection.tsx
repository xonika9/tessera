import { useRef, useState } from "react";
import { useT } from "#app/newtab/i18n";
import { Button, Group, Hint, SectionTitle } from "#app/newtab/settings/controls";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useExclusive } from "#app/newtab/use-exclusive";
import {
  BackupError,
  backupFileName,
  createBackup,
  readBackup,
  restoreBackupWithRollback,
} from "#app/shared/backup";
import { broadcast } from "#app/shared/broadcast";
import { errorDetail } from "#app/shared/errors";
import { getKeyValueStore } from "#app/shared/kv";

/** Decodes an image through a temporary object URL so unreadable bytes fail before restore. */
async function validateImage(blob: Blob): Promise<void> {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("image could not be decoded"));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BackupSection() {
  const t = useT();
  const config = useConfigStore((s) => s.config);
  const updateConfig = useConfigStore((s) => s.updateConfig);
  const tree = useBookmarksStore((s) => s.tree);
  const fileRef = useRef<HTMLInputElement>(null);
  const { busy, run } = useExclusive();
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const backup = () =>
    run(async () => {
      try {
        const payload = await createBackup(config, getKeyValueStore(), tree);
        download(backupFileName(), JSON.stringify(payload, null, 2));
        setStatus({ ok: true, text: t("backup.saved") });
      } catch (error) {
        setStatus({
          ok: false,
          text: t("backup.errorExport", { detail: errorDetail(error) }),
        });
      }
    });

  const restore = (file: File | undefined) => {
    if (!file) return;
    return run(async () => {
      try {
        const payload = readBackup(await file.text());
        const restored = await restoreBackupWithRollback(
          payload,
          getKeyValueStore(),
          tree,
          validateImage,
        );
        try {
          await updateConfig(restored.config);
        } catch (error) {
          try {
            await restored.rollback();
          } catch (rollbackError) {
            setStatus({
              ok: false,
              text: t("backup.errorRestoreRollbackFailed", {
                detail: errorDetail(error),
                rollbackDetail: errorDetail(rollbackError),
              }),
            });
            return;
          }
          setStatus({
            ok: false,
            text: t("backup.errorRestoreRolledBack", { detail: errorDetail(error) }),
          });
          return;
        }
        broadcast({ type: "wallpaper-changed" });
        broadcast({ type: "custom-icons-changed" });
        setStatus({ ok: true, text: t("backup.restored") });
      } catch (error) {
        let text: string;
        if (!(error instanceof BackupError)) {
          text = t("backup.errorRestore", { detail: errorDetail(error) });
        } else if (error.kind === "json") {
          text = t("backup.errorJson");
        } else {
          text = t("backup.errorFormat", { detail: error.detail });
        }
        setStatus({ ok: false, text });
      }
    });
  };

  return (
    <>
      <SectionTitle>{t("settings.nav.backup")}</SectionTitle>
      <Group title={t("backup.backup")}>
        <Hint>{t("backup.backupHint")}</Hint>
        <div className="flex items-center gap-3">
          <Button primary disabled={busy} onClick={() => void backup()}>
            {t("backup.backup")}
          </Button>
        </div>
      </Group>
      <Group title={t("backup.restore")}>
        <Hint>{t("backup.restoreHint")}</Hint>
        <div className="flex items-center gap-3">
          <Button disabled={busy} onClick={() => fileRef.current?.click()}>
            {t("backup.restore")}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            data-testid="restore-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void restore(file);
            }}
          />
        </div>
      </Group>
      {status && (
        <p
          className={status.ok ? "text-muted-foreground text-sm" : "text-destructive text-sm"}
          role={status.ok ? "status" : "alert"}
          data-testid="backup-status"
        >
          {status.text}
        </p>
      )}
    </>
  );
}
