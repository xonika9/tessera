import { hasOverlay } from "#app/newtab/state/ui-store";

/**
 * After an overlay closes, hands focus back to `opener`, or to the first `fallbackSelector`
 * match when the opener is gone or was the bare page. Waits a microtask so the closing overlay
 * settles first; does nothing if another overlay is open or something already took focus.
 */
export function restoreFocus(opener: Element | null, fallbackSelector: string): void {
  queueMicrotask(() => {
    const active = document.activeElement;
    if (hasOverlay() || (active && active !== document.body)) return;
    const target =
      opener instanceof HTMLElement && opener.isConnected && opener !== document.body
        ? opener
        : document.querySelector<HTMLElement>(fallbackSelector);
    target?.focus();
  });
}
