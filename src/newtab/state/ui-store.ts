import { create } from "zustand";
import { getT } from "#app/newtab/i18n";
import type { ClipboardState } from "#app/newtab/state/clipboard";
import { EMPTY_SELECTION, type Selection, toggleSelection } from "#app/newtab/state/selection";
import { showToast } from "#app/newtab/state/toast-store";
import { getPlatform } from "#app/platform/index";
import type { OpenManyTarget } from "#app/platform/types";
import type { SettingsSection } from "#app/shared/settings-sections";

export type MenuState =
  | { kind: "empty"; x: number; y: number; folderId: string }
  | {
      kind: "bookmark" | "folder";
      x: number;
      y: number;
      ids: string[];
      targetId: string;
      /** This right-click created the selection; it is dropped if the menu closes without an action. */
      createdSelection?: boolean;
    };

export type DialogState =
  | { kind: "bookmark"; mode: "add"; parentId: string }
  | { kind: "bookmark"; mode: "edit"; id: string }
  | { kind: "folder"; mode: "add"; parentId: string }
  | { kind: "folder"; mode: "edit"; id: string }
  | { kind: "delete"; ids: string[] }
  | { kind: "icon"; id: string }
  | { kind: "move"; ids: string[] }
  | { kind: "shortcuts" }
  | { kind: "open-many"; urls: string[]; target: OpenManyTarget };

export interface SearchState {
  open: boolean;
  query: string;
  /** `select`: the prefilled text is selected for retyping; `end`: the caret follows typed text. */
  caret: "select" | "end";
}

const SEARCH_CLOSED: SearchState = { open: false, query: "", caret: "select" };

interface UiState {
  menu: MenuState | null;
  dialog: DialogState | null;
  search: SearchState;
  selection: Selection;
  clipboard: ClipboardState | null;

  openMenu(menu: MenuState): void;
  closeMenu(): void;
  /** A menu item was chosen: the selection made by the right-click is no longer provisional. */
  keepMenuSelection(): void;
  openDialog(dialog: DialogState): void;
  closeDialog(): void;
  /** Closes `dialog` only while it is still the open one, leaving a newer dialog alone. */
  closeDialogIf(dialog: DialogState): void;
  openSearch(query?: string, caret?: SearchState["caret"]): void;
  /** Edits the query while the lazy search input has not mounted yet. */
  setSearchQuery(query: string): void;
  closeSearch(): void;
  /** Opens (or focuses) the separate settings window. */
  openSettings(section?: SettingsSection): void;

  select(ids: string[]): void;
  toggleSelect(id: string): void;
  clearSelection(): void;
  setClipboard(clipboard: ClipboardState | null): void;
  /**
   * Drops selection ids no longer visible in the current view and clipboard ids
   * that no longer exist anywhere in the bookmark tree.
   */
  reconcileBookmarks(
    visibleIds: ReadonlySet<string>,
    existingIds: Pick<ReadonlySet<string>, "has">,
  ): void;
}

export const useUiStore = create<UiState>((set) => ({
  menu: null,
  dialog: null,
  search: SEARCH_CLOSED,
  selection: EMPTY_SELECTION,
  clipboard: null,

  openMenu: (menu) => set({ menu }),
  closeMenu: () =>
    set((s) => {
      if (s.menu === null) return s;
      const dropSelection = s.menu.kind !== "empty" && s.menu.createdSelection === true;
      return dropSelection ? { menu: null, selection: EMPTY_SELECTION } : { menu: null };
    }),
  keepMenuSelection: () =>
    set((s) =>
      s.menu === null || s.menu.kind === "empty" || !s.menu.createdSelection
        ? s
        : { menu: { ...s.menu, createdSelection: false } },
    ),
  openDialog: (dialog) => set({ dialog, menu: null }),
  closeDialog: () => set({ dialog: null }),
  closeDialogIf: (dialog) => set((s) => (s.dialog === dialog ? { dialog: null } : s)),
  openSearch: (query = "", caret = "select") =>
    set({ search: { open: true, query, caret }, menu: null }),
  setSearchQuery: (query) => set((s) => (s.search.open ? { search: { ...s.search, query } } : s)),
  closeSearch: () => set({ search: SEARCH_CLOSED }),
  openSettings: (section) => {
    set({ menu: null, search: SEARCH_CLOSED });
    getPlatform()
      .tabs.openSettings(section)
      .catch((failure) => {
        console.warn("[tessera] couldn't open settings:", failure);
        showToast({ message: getT()("toast.openSettingsFailed") });
      });
  },

  select: (ids) => set({ selection: { ids } }),
  toggleSelect: (id) => set((s) => ({ selection: toggleSelection(s.selection, id) })),
  clearSelection: () =>
    set((s) => (s.selection.ids.length === 0 ? s : { selection: EMPTY_SELECTION })),
  setClipboard: (clipboard) => set({ clipboard }),
  reconcileBookmarks: (visibleIds, existingIds) =>
    set((s) => {
      const selected = s.selection.ids.filter((id) => visibleIds.has(id));
      const selectionChanged = selected.length !== s.selection.ids.length;
      let clipboard = s.clipboard;
      if (clipboard) {
        const ids = clipboard.ids.filter((id) => existingIds.has(id));
        if (ids.length !== clipboard.ids.length) {
          clipboard = ids.length > 0 ? { ...clipboard, ids } : null;
        }
      }
      if (!selectionChanged && clipboard === s.clipboard) return s;
      return {
        ...(selectionChanged
          ? { selection: selected.length > 0 ? { ids: selected } : EMPTY_SELECTION }
          : {}),
        ...(clipboard !== s.clipboard ? { clipboard } : {}),
      };
    }),
}));

/** True while a menu, dialog, or the search overlay owns keyboard input. */
export function hasOverlay(): boolean {
  const { menu, dialog, search } = useUiStore.getState();
  return menu !== null || dialog !== null || search.open;
}

/**
 * Overlays close themselves on Escape; mark that key press as handled so the
 * global shortcuts in `App.tsx` do not also treat it as "go up / clear selection".
 */
function claimEscape(details: { reason: string; event: Event }) {
  if (details.reason === "escape-key") details.event.preventDefault();
}

/** `onOpenChange` handler for an overlay that is open while mounted: claims Escape, then closes. */
export function onDismiss(close: () => void) {
  return (open: boolean, details: Parameters<typeof claimEscape>[0]) => {
    if (open) return;
    claimEscape(details);
    close();
  };
}
