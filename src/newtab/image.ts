/** Largest side accepted for an uploaded or restored wallpaper (8K is still well below this). */
export const MAX_WALLPAPER_SIDE = 16_384;
/** Largest total pixel count accepted: fits 8K/ultrawide, blocks 16384² (~268 MP) bombs. */
export const MAX_WALLPAPER_PIXELS = 67_108_864;
/** Largest side accepted for an uploaded or restored custom icon (stored icons are at most 192 px). */
export const MAX_ICON_SIDE = 4096;
/** Largest total pixel count accepted for an uploaded or restored custom icon. */
export const MAX_ICON_PIXELS = MAX_ICON_SIDE ** 2;

/** True when the decoded image exceeds `maxSide` on either side. */
export function exceedsMaxSide(width: number, height: number, maxSide: number): boolean {
  return Math.max(width || 0, height || 0) > maxSide;
}

/** True when the decoded image exceeds `maxPixels` in total area. */
export function exceedsMaxPixels(width: number, height: number, maxPixels: number): boolean {
  return (width || 0) * (height || 0) > maxPixels;
}

/** True when a wallpaper exceeds either dimension or total pixel limit. */
export function exceedsWallpaperLimit(width: number, height: number): boolean {
  return (
    exceedsMaxSide(width, height, MAX_WALLPAPER_SIDE) ||
    exceedsMaxPixels(width, height, MAX_WALLPAPER_PIXELS)
  );
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("image could not be decoded"));
    img.src = url;
  });
  return img;
}

/**
 * Waits for the browser to report intrinsic dimensions via `onload` without forcing a
 * full raster decode (`img.decode()` would decompress bomb-sized bitmaps into memory).
 */
export async function probeImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    return await loadImage(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Decodes via `<img>` (unlike `createImageBitmap`, this also handles SVG files).
 * When `limits` is given, probes intrinsic dimensions via `onload` first so oversized
 * images fail before `img.decode()` decompresses the full bitmap.
 */
export async function decode(
  file: Blob,
  limits?: { maxSide: number; maxPixels: number },
): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    if (limits) {
      const img = await loadImage(url);
      if (
        exceedsMaxSide(img.naturalWidth, img.naturalHeight, limits.maxSide) ||
        exceedsMaxPixels(img.naturalWidth, img.naturalHeight, limits.maxPixels)
      ) {
        throw new Error("image exceeds maximum dimensions");
      }
      await img.decode();
      return img;
    }
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** `img` on a canvas whose longest side is at most `maxEdge` (never enlarged). */
export function drawScaled(img: HTMLImageElement, maxEdge: number): HTMLCanvasElement {
  // An SVG without its own size reports 0.
  const width = img.naturalWidth || maxEdge;
  const height = img.naturalHeight || maxEdge;
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}
