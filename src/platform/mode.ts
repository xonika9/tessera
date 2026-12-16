/**
 * Mode detection shared by the platform factory, IndexedDB, BroadcastChannel, and
 * localStorage helpers. `?mock=1` pages (and non-extension dev/test environments)
 * use the mock platform, so their storage and messages must not touch real user data.
 */
function hasMockParam(search: string): boolean {
  return new URLSearchParams(search).get("mock") === "1";
}

function hasChromeExtensionApis(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.bookmarks && chrome.storage);
}

export function isMockMode(): boolean {
  const forceMock = typeof window !== "undefined" && hasMockParam(window.location.search);
  return forceMock || !hasChromeExtensionApis();
}

export function isMockDocumentUrl(documentUrl: string): boolean {
  try {
    return hasMockParam(new URL(documentUrl).search);
  } catch {
    return false;
  }
}

/** Adds a mock-only suffix so mock pages never read or overwrite real-mode names. */
export function scopedName(realName: string): string {
  return isMockMode() ? `${realName}:mock` : realName;
}
