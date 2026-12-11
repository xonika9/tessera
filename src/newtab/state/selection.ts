/** Pure selection reducers (Finder-style): toggle with Cmd/Ctrl, range with Shift. */
export interface Selection {
  ids: string[];
  anchor: string | null;
}

export const EMPTY_SELECTION: Selection = { ids: [], anchor: null };

export function toggleSelection(selection: Selection, id: string): Selection {
  const has = selection.ids.includes(id);
  return {
    ids: has ? selection.ids.filter((x) => x !== id) : [...selection.ids, id],
    anchor: id,
  };
}

/** Selects every item between the anchor and `id` in `ordered`; `additive` keeps the rest. */
export function rangeSelection(
  selection: Selection,
  ordered: string[],
  id: string,
  additive: boolean,
): Selection {
  const anchor = selection.anchor && ordered.includes(selection.anchor) ? selection.anchor : id;
  const a = ordered.indexOf(anchor);
  const b = ordered.indexOf(id);
  const range = ordered.slice(Math.min(a, b), Math.max(a, b) + 1);
  const ids = additive ? [...new Set([...selection.ids, ...range])] : range;
  return { ids, anchor };
}
