import { useEffect, useState } from "react";
import { useConfigStore } from "#app/newtab/state/config-store";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";

/** Object URL for the uploaded wallpaper stored in IndexedDB (written by Stage 3 settings). */
function useWallpaperUrl(enabled: boolean, fileName: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setUrl(null);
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
      })
      .catch(() => setUrl(null));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // `fileName` changes whenever a new wallpaper is uploaded.
  }, [enabled, fileName]);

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
