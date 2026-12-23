import type { MessageKey, Translate } from "#app/shared/i18n";

/** Known `chrome.bookmarks` failures (matched on the browser's English message) → plain-language message. */
const KNOWN_SAVE_ERRORS: [pattern: RegExp, key: MessageKey][] = [
  [/root bookmark folder|can't modify the root/i, "error.root"],
  [/editing (of )?bookmarks (is|are)|disabled|managed by|policy/i, "error.policy"],
  [/into itself|child of itself|descendant/i, "error.intoItself"],
  [/invalid url|url is not valid/i, "bookmark.invalidUrl"],
  [/can't find|cannot find|could not find|no node|no bookmark|not found/i, "error.notFound"],
];

export function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * User-facing text for a failed bookmark write: a known cause in plain words, otherwise a generic
 * "try again". The raw detail goes to the console only.
 */
export function describeSaveError(failure: unknown, t: Translate): string {
  const detail = errorDetail(failure);
  console.warn("[tessera] save failed:", failure);
  const known = KNOWN_SAVE_ERRORS.find(([pattern]) => pattern.test(detail));
  return t(known ? known[1] : "dialog.failed");
}
