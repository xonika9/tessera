import { create } from "zustand";

/** Bumped whenever the stored wallpaper Blob may have changed. */
export const useWallpaperRevision = create<{ revision: number }>(() => ({ revision: 0 }));

/** Re-reads the wallpaper Blob after an upload or restore. */
export function reloadWallpaper() {
  useWallpaperRevision.setState((s) => ({ revision: s.revision + 1 }));
}
