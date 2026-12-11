import { create } from "zustand";
import type { ClipboardState } from "#app/newtab/state/clipboard";
import { EMPTY_SELECTION, type Selection, toggleSelection } from "#app/newtab/state/selection";

export type MenuState =
  | { kind: "empty"; x: number; y: number; folderId: string }
  | { kind: "bookmark" | "folder"; x: number; y: number; ids: string[]; targetId: string };

export type DialogState =
  | { kind: "bookmark"; mode: "add"; parentId: string }
  | { kind: "bookmark"; mode: "edit"; id: string }
  | { kind: "folder"; mode: "add"; parentId: string }
  | { kind: "folder"; mode: "edit"; id: string }
  | { kind: "delete"; ids: string[] }
  | { kind: "icon"; id: string };

export const SETTINGS_SECTIONS = [
  "layout",
  "icons",
  "dock",
  "theme",
  "background",
  "search",
  "language",
  "backup",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

interface UiState {
  menu: MenuState | null;
  dialog: DialogState | null;
  search: { open: boolean; query: string };
  settings: { open: boolean; section: SettingsSection };
  selection: Selection;
  clipboard: ClipboardState | null;

  openMenu(menu: MenuState): void;
  closeMenu(): void;
  openDialog(dialog: DialogState): void;
  closeDialog(): void;
  openSearch(query?: string): void;
  closeSearch(): void;
  openSettings(section?: SettingsSection): void;
  setSettingsSection(section: SettingsSection): void;
  closeSettings(): void;

  select(ids: string[]): void;
  toggleSelect(id: string): void;
  clearSelection(): void;
  setClipboard(clipboard: ClipboardState | null): void;
}

export const useUiStore = create<UiState>((set) => ({
  menu: null,
  dialog: null,
  search: { open: false, query: "" },
  settings: { open: false, section: "layout" },
  selection: EMPTY_SELECTION,
  clipboard: null,

  openMenu: (menu) => set({ menu }),
  closeMenu: () => set({ menu: null }),
  openDialog: (dialog) => set({ dialog, menu: null }),
  closeDialog: () => set({ dialog: null }),
  openSearch: (query = "") => set({ search: { open: true, query }, menu: null }),
  closeSearch: () => set({ search: { open: false, query: "" } }),
  openSettings: (section) =>
    set((s) => ({
      menu: null,
      search: { open: false, query: "" },
      settings: { open: true, section: section ?? s.settings.section },
    })),
  setSettingsSection: (section) => set({ settings: { open: true, section } }),
  closeSettings: () => set((s) => ({ settings: { ...s.settings, open: false } })),

  select: (ids) => set({ selection: { ids, anchor: ids[ids.length - 1] ?? null } }),
  toggleSelect: (id) => set((s) => ({ selection: toggleSelection(s.selection, id) })),
  clearSelection: () => set({ selection: EMPTY_SELECTION }),
  setClipboard: (clipboard) => set({ clipboard }),
}));

/** True while a menu, dialog, or the search overlay owns keyboard input. */
export function hasOverlay(): boolean {
  const { menu, dialog, search, settings } = useUiStore.getState();
  return menu !== null || dialog !== null || search.open || settings.open;
}
