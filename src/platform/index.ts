import { createChromePlatform } from "#app/platform/chrome";
import { createMockPlatform } from "#app/platform/mock";
import { isMockMode } from "#app/platform/mode";
import type { PlatformAdapters } from "#app/platform/types";

let cachedPlatform: PlatformAdapters | null = null;

export function getPlatform(): PlatformAdapters {
  if (cachedPlatform) return cachedPlatform;

  cachedPlatform = isMockMode() ? createMockPlatform() : createChromePlatform();
  return cachedPlatform;
}
