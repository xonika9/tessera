/** Largest side accepted for an uploaded or restored wallpaper (8K is still well below this). */
export const MAX_WALLPAPER_SIDE = 16_384;
/** Largest total pixel count accepted: fits 8K/ultrawide, blocks 16384² (~268 MP) bombs. */
export const MAX_WALLPAPER_PIXELS = 67_108_864;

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

/**
 * Waits for the browser to report intrinsic dimensions via `onload` without forcing a
 * full raster decode (`img.decode()` would decompress bomb-sized bitmaps into memory).
 */
export async function probeImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("image could not be decoded"));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Decodes via `<img>` (unlike `createImageBitmap`, this also handles SVG files). */
export async function decode(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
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
