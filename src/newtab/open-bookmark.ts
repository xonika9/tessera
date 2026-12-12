import type { MouseEvent } from "react";
import { getPlatform } from "#app/platform/index";

/** `Cmd/Ctrl+Click` and middle-click open in a background tab; plain click opens in place. */
export function isBackgroundOpen(event: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey">) {
  return event.button === 1 || event.metaKey || event.ctrlKey;
}

export function openBookmark(url: string, event: MouseEvent) {
  event.preventDefault();
  void getPlatform().tabs.open(url, isBackgroundOpen(event) ? "background" : "current");
}
