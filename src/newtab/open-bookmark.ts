import type { MouseEvent } from "react";
import { getPlatform } from "#app/platform/index";

/**
 * Plain click opens in place; middle-click opens a background tab.
 * (`Cmd/Ctrl+Click` is reserved for multi-selection since Stage 2.)
 */
export function openBookmark(url: string, event: MouseEvent) {
  event.preventDefault();
  void getPlatform().tabs.open(url, { background: event.button === 1 });
}
