import { getPublicHost } from "#app/shared/url";

/**
 * Online favicon sources, tried in order. Both answer `404` (with a generic
 * placeholder body) when they know no icon for the host, so only `2xx` image
 * responses count. Their origins are listed in `host_permissions`, which lets
 * extension pages read the bytes despite missing CORS headers.
 */
export const REMOTE_FAVICON_SOURCES: ((host: string) => string)[] = [
  (host) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`,
  (host) => `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`,
];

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

/** Fetches `host`'s favicon from the first source that has one; never sends private hosts. */
export async function fetchRemoteFavicon(host: string): Promise<string | null> {
  if (getPublicHost(`https://${host}/`) !== host) return null;
  for (const source of REMOTE_FAVICON_SOURCES) {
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
      return await blobToDataUrl(blob.type ? blob : new Blob([blob], { type }));
    } catch {
      // Offline, timeout, or blocked: try the next source.
    }
  }
  return null;
}
