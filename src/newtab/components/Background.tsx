import { useEffect, useState } from "react";
import { create } from "zustand";
import { useConfigStore } from "#app/newtab/state/config-store";
import { averageColor } from "#app/shared/color";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";

const useWallpaperRevision = create<{ revision: number }>(() => ({ revision: 0 }));

/** Average color of the shown wallpaper (`null` until analyzed or when none is shown). */
export const useWallpaperColor = create<{ color: string | null }>(() => ({ color: null }));

function analyzeWallpaper(url: string, isCurrent: () => boolean) {
  const img = new Image();
  img.onload = () => {
    if (!isCurrent()) return;
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, 32, 32);
    useWallpaperColor.setState({ color: averageColor(ctx.getImageData(0, 0, 32, 32).data) });
  };
  img.src = url;
}

/** Re-reads the wallpaper Blob after an upload or restore. */
export function reloadWallpaper() {
  useWallpaperRevision.setState((s) => ({ revision: s.revision + 1 }));
}

/** Object URL for the uploaded wallpaper stored in IndexedDB (written by Stage 3 settings). */
function useWallpaperUrl(enabled: boolean, fileName: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const revision = useWallpaperRevision((s) => s.revision);

  useEffect(() => {
    if (!enabled) {
      setUrl(null);
      useWallpaperColor.setState({ color: null });
      return;
    }
    let objectUrl: string | null = null;
    let alive = true;
    void getKeyValueStore()
      .get<Blob>(KV_KEYS.wallpaper)
      .then((blob) => {
        if (!alive || !(blob instanceof Blob)) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
        analyzeWallpaper(objectUrl, () => alive);
      })
      .catch(() => setUrl(null));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // `fileName`/`revision` change whenever a new wallpaper is uploaded or restored.
  }, [enabled, fileName, revision]);

  return url;
}

export function Background() {
  const theme = useConfigStore((s) => s.config.theme);
  const wallpaper = useWallpaperUrl(theme.backgroundSource === "file", theme.backgroundFileName);

  let style: React.CSSProperties;
  if (theme.backgroundSource === "color") {
    style = { backgroundColor: theme.backgroundColor, backgroundImage: "none" };
  } else if (theme.backgroundSource === "file" && wallpaper) {
    style = { backgroundImage: `url("${wallpaper}")` };
  } else {
    style = {};
  }

  return (
    <div className="background" aria-hidden data-testid="background">
      <div className="background-image" style={style} data-source={theme.backgroundSource} />
      {theme.filterActive && (
        <div
          className="background-filter"
          data-testid="background-filter"
          style={{
            backgroundColor: theme.filterColor,
            opacity: theme.filterOpacity,
            mixBlendMode: theme.filterBlendMode,
          }}
        />
      )}
    </div>
  );
}
