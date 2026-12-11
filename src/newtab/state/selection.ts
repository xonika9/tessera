/** Pure selection reducer: `Shift+Click` toggles a tile; marquee replaces or extends. */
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
