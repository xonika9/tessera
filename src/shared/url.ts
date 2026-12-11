const SECOND_LEVEL_LABELS = new Set(["co", "com", "org", "net", "gov", "ac", "edu", "ne", "or"]);

/** Hostname without `www.`; falls back to the scheme for host-less URLs (`file:`, `about:`). */
export function getHostKey(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.replace(/^www\./, "");
    if (host) return host;
    return url.protocol.replace(/:$/, "");
  } catch {
    return rawUrl;
  }
}

/** Readable name for a text tile: `github.com` → `github`, `news.bbc.co.uk` → `bbc`. */
export function getDomainStem(rawUrl: string): string {
  const host = getHostKey(rawUrl);
  if (/^[\d.]+$/.test(host) || host.includes(":") || !host.includes(".")) return host;
  const parts = host.split(".");
  const last = parts.length - 1;
  const secondLevel = parts[last - 1] ?? host;
  if (
    parts.length >= 3 &&
    SECOND_LEVEL_LABELS.has(secondLevel) &&
    (parts[last]?.length ?? 0) <= 2
  ) {
    return parts[last - 2] ?? secondLevel;
  }
  return secondLevel;
}
