const SECOND_LEVEL_LABELS = new Set([
  "ac",
  "asn",
  "biz",
  "co",
  "com",
  "ed",
  "edu",
  "gen",
  "go",
  "gob",
  "gov",
  "govt",
  "gr",
  "id",
  "ind",
  "info",
  "ltd",
  "me",
  "mil",
  "mod",
  "msk",
  "ne",
  "net",
  "nhs",
  "nom",
  "or",
  "org",
  "plc",
  "police",
  "pp",
  "res",
  "sch",
  "school",
  "spb",
  "web",
]);

/** URL fragment (without `#`) that opens folder `id` on the New Tab page. */
export function folderHash(id: string): string {
  return `folder=${encodeURIComponent(id)}`;
}

/** Folder id of a `#folder=<id>` fragment, or `null`. */
export function folderIdFromHash(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, "")).get("folder");
}

/** True for `javascript:` links, which Tessera never opens. */
export function isBookmarklet(url: string): boolean {
  try {
    if (new URL(url.trim()).protocol === "javascript:") return true;
  } catch {
    // Fall back to the WHATWG-style normalization below for URLs `new URL` rejects.
  }
  // The URL parser strips leading C0 controls/spaces and ASCII tab/newline anywhere.
  const normalized = url.replace(/[\t\n\r]/g, "");
  let start = 0;
  while (start < normalized.length && normalized.charCodeAt(start) <= 0x20) start += 1;
  return /^javascript:/i.test(normalized.slice(start));
}

function hostKeyFromUrl(url: URL): string {
  return url.hostname.replace(/^www\./, "") || url.protocol.replace(/:$/, "");
}

/** Hostname without `www.`; falls back to the scheme for host-less URLs (`file:`, `about:`). */
export function getHostKey(rawUrl: string): string {
  try {
    return hostKeyFromUrl(new URL(rawUrl));
  } catch {
    return rawUrl;
  }
}

/**
 * Cache key for a page's favicon visual: the host key, plus the non-default port for
 * local/private HTTP(S) hosts so services on different ports do not share an icon.
 * Public hosts keep host-only keying (one online lookup per host); paths never enter it.
 */
export function getFaviconHostKey(rawUrl: string): string {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return rawUrl;
  }
  const host = hostKeyFromUrl(url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return host;
  if (publicHostFromUrl(url) !== null) return host;
  return url.port ? `${host}:${url.port}` : host;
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

/**
 * Key that identifies "the same bookmark" across browsers and profiles (where
 * `chrome.bookmarks` ids differ): host without `www.` in lowercase, path without a
 * trailing slash, and query; scheme (`http`/`https`) and `#hash` are ignored.
 */
export function bookmarkUrlKey(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    if (!url.host) return url.href;
    const host = url.host.toLowerCase().replace(/^www\./, "");
    const path = url.pathname.replace(/\/+$/, "");
    return `${host}${path}${url.search}`;
  } catch {
    return rawUrl.trim();
  }
}

/** Accepts `example.com` as `https://example.com`; keeps explicit schemes (`chrome://`, `file:`). */
export function normalizeUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const hasScheme =
    /^[a-z][a-z\d+.-]*:\/\//i.test(value) || /^(mailto|about|data|javascript):/i.test(value);
  try {
    return new URL(hasScheme ? value : `https://${value}`).toString();
  } catch {
    return null;
  }
}

const PRIVATE_SUFFIXES = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".intranet",
  ".intra",
  ".private",
  ".lan",
  ".home",
  ".corp",
  ".arpa",
  ".alt",
  ".onion",
  ".i2p",
  ".test",
  ".invalid",
  ".example",
];

/** True when `host` equals a private suffix or sits beneath it on a label boundary. */
function hasPrivateSuffix(host: string): boolean {
  return PRIVATE_SUFFIXES.some((suffix) => {
    const bare = suffix.slice(1);
    return host === bare || host.endsWith(suffix);
  });
}

function publicHostFromUrl(url: URL): string | null {
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".")) return null;
  if (host.startsWith(".") || host.endsWith(".") || host.includes("..")) return null;
  // Any IP literal (IPv4 or bracketed IPv6) stays local; public IPs rarely have favicons worth fetching.
  if (host.startsWith("[") || /^[\d.]+$/.test(host)) return null;
  if (hasPrivateSuffix(host)) return null;
  return host;
}

/**
 * Hostname of an `http(s)` URL that may be sent to a third-party favicon service,
 * or `null` for anything local or private: `localhost`, single-label hosts,
 * private-use, special-use, and reserved suffixes (`*.local`, `*.internal`,
 * `*.onion`, `*.i2p`, `*.test`, `*.invalid`, `*.example`, …), IP literals
 * (`127.*`, `10.*`, `192.168.*`, `172.16–31.*`, IPv6, …), and non-web schemes
 * (`chrome://`, `file://`, `about:`).
 */
export function getPublicHost(rawUrl: string): string | null {
  try {
    return publicHostFromUrl(new URL(rawUrl));
  } catch {
    return null;
  }
}

/**
 * A URL as shown in lists: `host/path?query` without the `http(s)://` scheme and without a
 * trailing slash. Other schemes (`chrome://…`, `file://…`) are kept whole.
 */
export function displayUrl(rawUrl: string): string {
  const text = rawUrl.trim().replace(/^https?:\/\//i, "");
  return text.replace(/\/+$/, "") || rawUrl.trim();
}
