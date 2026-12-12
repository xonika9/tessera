import { getPublicHost } from "#app/shared/url";

/**
 * Online favicon sources, tried in order. Both answer `404` (with a generic
 * placeholder body) when they know no icon for the host, so only `2xx` image
 * responses count. Their origins are listed in `host_permissions`, which lets
 * extension pages read the bytes despite missing CORS headers.
 */
/**
 * Asked by the site's `https://` root (just the origin, never the bookmark's path): Google
 * then finds large icons that a bare-domain lookup misses (e.g. 64 px for keep.google.com,
 * which answers 404 by domain).
 */
const googleSource = (host: string) =>
  `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(`https://${host}/`)}&sz=${HIRES_REQUEST_SIZE}`;

export const REMOTE_FAVICON_SOURCES: ((host: string) => string)[] = [
  googleSource,
  (host) => `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`,
];

/**
 * Google returns the site's largest icon up to this size (e.g. an apple-touch-icon),
 * or its small favicon unchanged when the site has nothing bigger.
 */
const HIRES_REQUEST_SIZE = 128;
const TIMEOUT_MS = 6000;
/** Smaller bodies are empty/1×1 placeholders. */
const MIN_BYTES = 64;
const MAX_BYTES = 256 * 1024;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Pixel width of a raster image; `Infinity` for SVG and formats `createImageBitmap` cannot size. */
async function imageWidth(blob: Blob, type: string): Promise<number> {
  if (type.includes("svg")) return Number.POSITIVE_INFINITY;
  try {
    const bitmap = await createImageBitmap(blob);
    const width = Math.min(bitmap.width, bitmap.height);
    bitmap.close();
    return width;
  } catch {
    return 0;
  }
}

/**
 * Fetches `host`'s favicon from the first source that has one; never sends private hosts.
 * With `minSize`, asks only Google for a large icon and returns it only when it really
 * is at least `minSize` px, so a sharp version can replace the browser's small favicon.
 */
export async function fetchRemoteFavicon(
  host: string,
  options: { minSize?: number } = {},
): Promise<string | null> {
  if (getPublicHost(`https://${host}/`) !== host) return null;
  const { minSize } = options;
  for (const source of minSize ? [googleSource] : REMOTE_FAVICON_SOURCES) {
    try {
      const response = await fetch(source(host), {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) continue;
      const blob = await response.blob();
      const type = response.headers.get("content-type") ?? blob.type;
      if (!type.startsWith("image/") || blob.size < MIN_BYTES || blob.size > MAX_BYTES) continue;
      if (minSize && (await imageWidth(blob, type)) < minSize) continue;
      return await blobToDataUrl(blob.type ? blob : new Blob([blob], { type }));
    } catch {
      // Offline, timeout, or blocked: try the next source.
    }
  }
  return null;
}
