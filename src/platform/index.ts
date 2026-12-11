import { createChromePlatform } from "#app/platform/chrome";
import { createMockPlatform } from "#app/platform/mock";
import type { PlatformAdapters } from "#app/platform/types";

let cachedPlatform: PlatformAdapters | null = null;

export function getPlatform(): PlatformAdapters {
  if (cachedPlatform) return cachedPlatform;

  const forceMock =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("mock") === "1";

  const hasChromeBookmarks =
    typeof chrome !== "undefined" && Boolean(chrome.bookmarks && chrome.storage);

  cachedPlatform = !forceMock && hasChromeBookmarks ? createChromePlatform() : createMockPlatform();
  return cachedPlatform;
}
