import { exceedsWallpaperLimit, probeImage } from "#app/newtab/image";
import { useConfigStore } from "#app/newtab/state/config-store";
import { broadcast } from "#app/shared/broadcast";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { ASSETS_LOCK, withCrossPageLock } from "#app/shared/locks";

export type WallpaperUploadResult = "saved" | "superseded" | "unreadable" | "too-large" | "failed";

let uploadSequence = 0;

/**
 * Starts a new wallpaper upload and returns a check that stays true until the user picks
 * another background. Module-level so leaving and reopening the Background section cannot
 * revive an older upload's stale guard.
 */
export function beginWallpaperUpload(): () => boolean {
  uploadSequence += 1;
  const seq = uploadSequence;
  return () => seq === uploadSequence;
}

/** Marks every in-flight wallpaper upload as superseded by a newer background choice. */
export function supersedePendingWallpaperUploads(): void {
  uploadSequence += 1;
}

/**
 * Stores `file` as the wallpaper and points the config at it, as one step: when the config
 * cannot be saved, the previous image comes back. `isCurrent` turns false once the user picks
 * something newer; a slow upload then stops without writing anything.
 */
export async function uploadWallpaper(
  file: File,
  isCurrent: () => boolean,
): Promise<WallpaperUploadResult> {
  let image: HTMLImageElement;
  try {
    image = await probeImage(file);
  } catch {
    return isCurrent() ? "unreadable" : "superseded";
  }
  if (!isCurrent()) return "superseded";
  if (exceedsWallpaperLimit(image.naturalWidth, image.naturalHeight)) {
    return "too-large";
  }
  try {
    // Image and config change under one lock, so a restore cannot land between them.
    const saved = await withCrossPageLock(ASSETS_LOCK, async () => {
      if (!isCurrent()) return false;
      const kv = getKeyValueStore();
      const previous = await kv.get<Blob>(KV_KEYS.wallpaper);
      if (!isCurrent()) return false;
      const restorePrevious = async () => {
        if (previous) await kv.set(KV_KEYS.wallpaper, previous);
        else await kv.delete(KV_KEYS.wallpaper);
      };
      await kv.set(KV_KEYS.wallpaper, file);
      if (!isCurrent()) {
        await restorePrevious();
        return false;
      }
      const previousTheme = useConfigStore.getState().config.theme;
      const previousBackgroundFileName = previousTheme.backgroundFileName;
      const previousBackgroundSource = previousTheme.backgroundSource;
      try {
        await useConfigStore.getState().patchConfig((config) => {
          if (!isCurrent()) return config;
          return {
            ...config,
            theme: { ...config.theme, backgroundSource: "file", backgroundFileName: file.name },
          };
        });
      } catch (failure) {
        await restorePrevious();
        throw failure;
      }
      // A newer background pick may have arrived while the config save was queued.
      if (!isCurrent()) {
        await restorePrevious();
        // A newer choice may already have been merged onto the stale file name; restore the
        // previous source and name without overwriting that choice.
        await useConfigStore.getState().patchConfig((config) => {
          if (config.theme.backgroundFileName !== file.name) return config;
          return {
            ...config,
            theme: {
              ...config.theme,
              backgroundSource:
                config.theme.backgroundSource === "file"
                  ? previousBackgroundSource
                  : config.theme.backgroundSource,
              backgroundFileName: previousBackgroundFileName,
            },
          };
        });
        return false;
      }
      return true;
    });
    if (!saved) return "superseded";
  } catch (failure) {
    console.warn("[tessera] saving the wallpaper failed:", failure);
    return "failed";
  }
  broadcast({ type: "wallpaper-changed" });
  return "saved";
}
