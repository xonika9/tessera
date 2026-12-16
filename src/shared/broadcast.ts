import { scopedName } from "#app/platform/mode";
import type { SettingsSection } from "#app/shared/settings-sections";

/**
 * Messages between extension pages (New Tab pages and the settings window).
 * Config changes already travel through storage; these cover state kept elsewhere
 * (IndexedDB assets, in-memory caches) and window coordination.
 */
export type TesseraMessage =
  | { type: "wallpaper-changed" }
  | { type: "custom-icons-changed" }
  | { type: "custom-icon-changed"; id: string }
  | { type: "favicon-cache-cleared" }
  | { type: "favicon-refreshed"; host: string }
  | { type: "settings-section"; section: SettingsSection };

const CHANNEL = "tessera";

function openChannel(): BroadcastChannel {
  return new BroadcastChannel(scopedName(CHANNEL));
}

/** Delivers `message` to every other open page of the extension (same origin). */
export function broadcast(message: TesseraMessage): void {
  const channel = openChannel();
  channel.postMessage(message);
  channel.close();
}

export function onBroadcast(handler: (message: TesseraMessage) => void): () => void {
  const channel = openChannel();
  channel.onmessage = (event: MessageEvent<TesseraMessage>) => handler(event.data);
  return () => channel.close();
}
