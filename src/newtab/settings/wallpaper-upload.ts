import { decode } from "#app/newtab/image";
import { useConfigStore } from "#app/newtab/state/config-store";
import { broadcast } from "#app/shared/broadcast";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { ASSETS_LOCK, withCrossPageLock } from "#app/shared/locks";

export type WallpaperUploadResult = "saved" | "superseded" | "unreadable" | "failed";

/**
 * Stores `file` as the wallpaper and points the config at it, as one step: when the config
 * cannot be saved, the previous image comes back. `isCurrent` turns false once the user picks
 * something newer; a slow upload then stops without writing anything.
 */
export async function uploadWallpaper(
  file: File,
  isCurrent: () => boolean,
): Promise<WallpaperUploadResult> {
  try {
    await decode(file);
  } catch {
    return isCurrent() ? "unreadable" : "superseded";
  }
  if (!isCurrent()) return "superseded";
  try {
    // Image and config change under one lock, so a restore cannot land between them.
    const saved = await withCrossPageLock(ASSETS_LOCK, async () => {
      if (!isCurrent()) return false;
      const kv = getKeyValueStore();
      const previous = await kv.get<Blob>(KV_KEYS.wallpaper);
      if (!isCurrent()) return false;
      await kv.set(KV_KEYS.wallpaper, file);
      try {
        await useConfigStore.getState().patchConfig((config) => ({
          ...config,
          theme: { ...config.theme, backgroundSource: "file", backgroundFileName: file.name },
        }));
      } catch (failure) {
        if (previous) await kv.set(KV_KEYS.wallpaper, previous);
        else await kv.delete(KV_KEYS.wallpaper);
        throw failure;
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
