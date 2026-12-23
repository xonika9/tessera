/** First user-perceived character of `text` (an emoji stays whole), or "" when it is blank. */
export function initialGrapheme(text: string): string {
  const trimmed = text.trim();
  if (typeof Intl.Segmenter === "function") {
    const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(trimmed);
    return segments[Symbol.iterator]().next().value?.segment ?? "";
  }
  return [...trimmed][0] ?? "";
}
