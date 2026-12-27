import { useRef, useState } from "react";
import { useT } from "#app/newtab/i18n";
import {
  exceedsMaxPixels,
  exceedsMaxSide,
  MAX_WALLPAPER_PIXELS,
  MAX_WALLPAPER_SIDE,
} from "#app/newtab/image";
import { Button, Group, Hint, SectionTitle } from "#app/newtab/settings/controls";
import { supersedePendingWallpaperUploads } from "#app/newtab/settings/wallpaper-upload";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { useExclusive } from "#app/newtab/use-exclusive";
import {
  applyBackup,
  BackupError,
  backupFileName,
  createBackup,
  MAX_BACKUP_FILE_BYTES,
  type RestoreOutcome,
  readBackup,
} from "#app/shared/backup";
import { errorDetail } from "#app/shared/errors";
import { getKeyValueStore } from "#app/shared/kv";

/** A small file can still decode to a huge bitmap; stored icons are at most 192 px. */
const MAX_ICON_SIDE = 4096;

/** Decodes an image through a temporary object URL so unreadable bytes fail before restore. */
export async function validateImage(blob: Blob, label: string): Promise<void> {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("image could not be decoded"));
      image.src = url;
    });
    const maxSide = label === "wallpaper" ? MAX_WALLPAPER_SIDE : MAX_ICON_SIDE;
    if (exceedsMaxSide(image.naturalWidth, image.naturalHeight, maxSide)) {
      throw new BackupError("format", `${label}: image is larger than ${maxSide} px`);
    }
    const maxPixels = label === "wallpaper" ? MAX_WALLPAPER_PIXELS : MAX_ICON_SIDE ** 2;
    if (exceedsMaxPixels(image.naturalWidth, image.naturalHeight, maxPixels)) {
      throw new BackupError("format", `${label}: image is larger than ${maxPixels} pixels`);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Parses and applies a backup after cancelling any slower wallpaper upload still in flight. */
export async function restoreBackupFile(
  file: File,
  options: Parameters<typeof applyBackup>[1],
): Promise<RestoreOutcome> {
  const payload = readBackup(await file.text());
  supersedePendingWallpaperUploads();
  return applyBackup(payload, options);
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
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setStatus({
        ok: false,
        text: t("backup.errorTooLarge", { max: MAX_BACKUP_FILE_BYTES / (1024 * 1024) }),
      });
      return;
    }
    return run(async () => {
      try {
        const outcome = await restoreBackupFile(file, {
          kv: getKeyValueStore(),
          tree,
          validateImage,
          saveConfig: updateConfig,
        });
        if (outcome.status === "restored") {
          setStatus({ ok: true, text: t("backup.restored") });
        } else if (outcome.status === "rolled-back") {
          setStatus({
            ok: false,
            text: t("backup.errorRestoreRolledBack", { detail: errorDetail(outcome.error) }),
          });
        } else {
          setStatus({
            ok: false,
            text: t("backup.errorRestoreRollbackFailed", {
              detail: errorDetail(outcome.error),
              rollbackDetail: errorDetail(outcome.rollbackError),
            }),
          });
        }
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
