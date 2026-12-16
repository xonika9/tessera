export function onExtensionInstalled(listener: () => void): void {
  chrome.runtime.onInstalled.addListener(listener);
}
