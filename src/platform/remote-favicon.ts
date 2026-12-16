import { blobToDataUrl } from "#app/shared/backup";
import { getPublicHost } from "#app/shared/url";

/**
 * Asked by the site's `https://` root (just the origin, never the bookmark's path): Google
 * then finds large icons that a bare-domain lookup misses (e.g. 64 px for keep.google.com,
 * which answers 404 by domain).
 */
const googleSource = (host: string) =>
  `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(`https://${host}/`)}&sz=${HIRES_REQUEST_SIZE}`;

/**
 * Online favicon sources, tried in order. Both answer `404` (with a generic
 * placeholder body) when they know no icon for the host, so only `2xx` image
 * responses count. Their origins are listed in `host_permissions`, which lets
 * extension pages read the bytes despite missing CORS headers.
 */
const REMOTE_FAVICON_SOURCES: ((host: string) => string)[] = [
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

/** Pixel width of a raster image: `Infinity` for SVG, `0` when `createImageBitmap` cannot decode it. */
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

/** Normalized `image/*` MIME type from the response headers, or `null` when unusable. */
function responseImageType(response: Response): string | null {
  const header = response.headers.get("content-type");
  if (!header) return null;
  const type = (header.split(";", 1)[0] ?? "").trim().toLowerCase();
  return /^image\/[a-z0-9.+-]+$/.test(type) ? type : null;
}

/** Rejects malformed or out-of-range `Content-Length` before the body is read. */
function contentLengthAllowed(response: Response): boolean {
  const header = response.headers.get("content-length");
  if (header === null) return true;
  const value = header.trim();
  if (!/^\d+$/.test(value)) return false;
  const length = Number(value);
  return Number.isSafeInteger(length) && length >= MIN_BYTES && length <= MAX_BYTES;
}

/**
 * Fetches `host`'s favicon from the first source that has one; never sends private hosts.
 * With `minSize`, asks only Google for a large icon and returns it only when it really
 * is at least `minSize` px, so a sharp version can replace the browser's small favicon.
 * Aborting `signal` stops the active request and never tries the remaining sources.
 */
export async function fetchRemoteFavicon(
  host: string,
  options: { minSize?: number; signal?: AbortSignal } = {},
): Promise<string | null> {
  const { minSize, signal } = options;
  if (signal?.aborted) return null;
  if (getPublicHost(`https://${host}/`) !== host) return null;
  for (const source of minSize ? [googleSource] : REMOTE_FAVICON_SOURCES) {
    if (signal?.aborted) return null;
    try {
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      const response = await fetch(source(host), {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (signal?.aborted) return null;
      if (!response.ok) continue;
      const type = responseImageType(response);
      if (!type || !contentLengthAllowed(response)) continue;
      const blob = await response.blob();
      if (signal?.aborted) return null;
      if (blob.size < MIN_BYTES || blob.size > MAX_BYTES) continue;
      const width = await imageWidth(blob, type);
      if (signal?.aborted) return null;
      if (!(width > 0)) continue;
      if (minSize && width < minSize) continue;
      return await blobToDataUrl(blob.type === type ? blob : new Blob([blob], { type }));
    } catch {
      if (signal?.aborted) return null;
      // Offline, timeout, or blocked: try the next source.
    }
  }
  return null;
}
