import { useEffect, useState } from "react";
import { z } from "zod";
import { useWallpaperRevision } from "#app/newtab/components/Background";
import { useConfigStore } from "#app/newtab/state/config-store";
import { scopedName } from "#app/platform/mode";
import { bandLuminance, pickTextTone, type TextTone, textBands } from "#app/shared/backdrop";
import type { TesseraConfig } from "#app/shared/config";
import { getKeyValueStore, KV_KEYS } from "#app/shared/kv";
import { getTheme } from "#app/shared/themes";

/** Longest side of the cached wallpaper thumbnail: plenty to average brightness over bands. */
const THUMB_SIDE = 192;
/** Width of the canvas the page is rendered into for measuring (height follows the viewport). */
const SAMPLE_WIDTH = 96;
const TOPBAR_PX = 56;
/** Dock band: its height varies with icon size and viewport; the exact edge is not critical. */
const DOCK_PX = 128;

/** Canvas blend modes spelled like the CSS `mix-blend-mode` of `.background-filter`. */
const BLEND: Record<TesseraConfig["theme"]["filterBlendMode"], GlobalCompositeOperation> = {
  normal: "source-over",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
};

type Theme = TesseraConfig["theme"];

/** A small copy of the wallpaper (decoding the original once, then dropping it). */
async function loadThumbnail(blob: Blob): Promise<HTMLCanvasElement | null> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const width = image.naturalWidth || THUMB_SIDE;
    const height = image.naturalHeight || THUMB_SIDE;
    const scale = Math.min(1, THUMB_SIDE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Text tone for the page as it renders: the background (cover-fitted wallpaper or a solid
 * color, over the theme's base color) with the filter on top, averaged under the top bar,
 * the grid, and the dock. Cheap: one tiny canvas.
 */
export function measureBackdropTone(options: {
  theme: Theme;
  thumbnail: HTMLCanvasElement | null;
  viewport: { width: number; height: number };
  dockPx: number;
}): TextTone | null {
  const { theme, thumbnail, viewport, dockPx } = options;
  const width = SAMPLE_WIDTH;
  const height = Math.max(
    8,
    Math.round((SAMPLE_WIDTH * viewport.height) / Math.max(viewport.width, 1)),
  );
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  if (theme.backgroundSource === "color") {
    ctx.fillStyle = theme.backgroundColor;
    ctx.fillRect(0, 0, width, height);
  } else {
    if (!thumbnail) return null;
    ctx.fillStyle = getTheme(theme.id).vars["--theme-background-color"];
    ctx.fillRect(0, 0, width, height);
    // `background-size: cover; background-position: center`.
    const scale = Math.max(width / thumbnail.width, height / thumbnail.height);
    const drawWidth = thumbnail.width * scale;
    const drawHeight = thumbnail.height * scale;
    ctx.drawImage(
      thumbnail,
      (width - drawWidth) / 2,
      (height - drawHeight) / 2,
      drawWidth,
      drawHeight,
    );
  }
  if (theme.filterActive) {
    ctx.globalAlpha = theme.filterOpacity;
    ctx.globalCompositeOperation = BLEND[theme.filterBlendMode];
    ctx.fillStyle = theme.filterColor;
    ctx.fillRect(0, 0, width, height);
  }

  const { data } = ctx.getImageData(0, 0, width, height);
  const bands = textBands(viewport.height, TOPBAR_PX, dockPx);
  return pickTextTone(bands.map((band) => bandLuminance(data, width, height, band)));
}

// The last decision is kept in localStorage so a new tab starts with the right text color
// instead of flashing the theme's text until the wallpaper is measured again.
const CACHE_KEY = "tessera:backdrop-tone";
const storageKey = () => scopedName(CACHE_KEY);
const CacheSchema = z.object({ key: z.string(), tone: z.enum(["light", "dark"]) });

function cacheKey(theme: Theme): string {
  return JSON.stringify([
    theme.id,
    theme.backgroundSource,
    theme.backgroundSource === "color" ? theme.backgroundColor : theme.backgroundFileName,
    theme.filterActive && [theme.filterColor, theme.filterOpacity, theme.filterBlendMode],
  ]);
}

function readCachedTone(key: string): TextTone | null {
  try {
    const parsed = CacheSchema.safeParse(JSON.parse(localStorage.getItem(storageKey()) ?? "null"));
    return parsed.success && parsed.data.key === key ? parsed.data.tone : null;
  } catch {
    return null;
  }
}

function writeCachedTone(key: string, tone: TextTone) {
  try {
    localStorage.setItem(storageKey(), JSON.stringify({ key, tone }));
  } catch {
    // Storage may be unavailable; the cache is only an optimization.
  }
}

function useViewport() {
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  useEffect(() => {
    let timer = 0;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => setViewport({ width: window.innerWidth, height: window.innerHeight }),
        200,
      );
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", onResize);
    };
  }, []);
  return viewport;
}

/**
 * Measured text tone of the wallpaper or solid color behind the page, for
 * `textColorMode: "auto"`; `null` on the theme's own background (its own text applies),
 * for forced modes, and until the first measurement is ready.
 */
export function useBackdropTone(): TextTone | null {
  const theme = useConfigStore((s) => s.config.theme);
  const dockEnabled = useConfigStore((s) => s.config.dock.enabled);
  const revision = useWallpaperRevision((s) => s.revision);
  const viewport = useViewport();
  const active = theme.textColorMode === "auto" && theme.backgroundSource !== "theme";
  const key = cacheKey(theme);
  const [thumbnail, setThumbnail] = useState<{ id: string; canvas: HTMLCanvasElement | null }>();
  const [measured, setMeasured] = useState<{ key: string; tone: TextTone | null }>();

  // Decode the wallpaper once per upload (not per render or resize).
  const fileId = `${theme.backgroundFileName}:${revision}`;
  const wantsFile = active && theme.backgroundSource === "file";
  useEffect(() => {
    if (!wantsFile) return;
    let stale = false;
    void (async () => {
      let canvas: HTMLCanvasElement | null = null;
      try {
        const blob = await getKeyValueStore().get<Blob>(KV_KEYS.wallpaper);
        canvas = blob ? await loadThumbnail(blob) : null;
      } catch {
        // A failed read leaves the page without a measured tone, as when no image is set.
      }
      if (!stale) setThumbnail({ id: fileId, canvas });
    })();
    return () => {
      stale = true;
    };
  }, [wantsFile, fileId]);

  const thumbnailReady = thumbnail?.id === fileId;
  useEffect(() => {
    if (!active) return;
    if (theme.backgroundSource === "file" && !thumbnailReady) return;
    const tone = measureBackdropTone({
      theme,
      thumbnail: thumbnailReady ? (thumbnail?.canvas ?? null) : null,
      viewport,
      dockPx: dockEnabled ? DOCK_PX : 0,
    });
    setMeasured({ key, tone });
    if (tone) writeCachedTone(key, tone);
  }, [active, theme, thumbnail, thumbnailReady, viewport, dockEnabled, key]);

  if (!active) return null;
  if (measured?.key === key && measured.tone) return measured.tone;
  return readCachedTone(key);
}
