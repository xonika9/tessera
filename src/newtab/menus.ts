import {
  AppWindow,
  BookmarkPlus,
  ClipboardPaste,
  Copy,
  FolderInput,
  FolderPlus,
  ImageIcon,
  Keyboard,
  Layers,
  Library,
  type LucideIcon,
  Pencil,
  Scissors,
  Search,
  Settings,
  SquareArrowOutUpRight,
  Trash2,
  VenetianMask,
} from "lucide-react";
import type { MouseEvent as ReactMouseEvent } from "react";
import {
  collectUrls,
  cutOrCopy,
  folderPageUrl,
  openBookmarkManager,
  openUrlsConfirmed,
  paste,
} from "#app/newtab/actions";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { type MenuState, useUiStore } from "#app/newtab/state/ui-store";
import type { Translate } from "#app/shared/i18n";
import { getHostKey } from "#app/shared/url";

export interface MenuItem {
  type: "item";
  id: string;
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  destructive?: boolean;
  disabled?: boolean;
  run: () => void;
}

export type MenuEntry = MenuItem | { type: "divider" };

/** Shortcuts `App.tsx` handles, as shown in menu rows and the shortcuts sheet. */
export type ShortcutId =
  | "cut"
  | "copy"
  | "paste"
  | "delete"
  | "undo"
  | "selectAll"
  | "search"
  | "openBackground";

export const isMac = () =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

/** Shortcut labels (`⌘X` on macOS, `Ctrl+X` elsewhere). */
export function shortcutLabel(id: ShortcutId, mac = isMac()): string {
  if (id === "delete") return mac ? "⌫" : "Del";
  if (id === "openBackground") return mac ? "⌘↩" : "Ctrl+Enter";
  const key = { cut: "X", copy: "C", paste: "V", undo: "Z", selectAll: "A", search: "K" }[id];
  return mac ? `⌘${key}` : `Ctrl+${key}`;
}

const ICONS: Record<string, LucideIcon> = {
  search: Search,
  "add-bookmark": BookmarkPlus,
  "add-folder": FolderPlus,
  "bookmark-manager": Library,
  paste: ClipboardPaste,
  settings: Settings,
  shortcuts: Keyboard,
  "open-tab": SquareArrowOutUpRight,
  "open-folder-tab": SquareArrowOutUpRight,
  "open-folder-window": AppWindow,
  move: FolderInput,
  "open-window": AppWindow,
  "open-incognito": VenetianMask,
  "open-all": Layers,
  "open-all-window": AppWindow,
  "open-all-incognito": VenetianMask,
  cut: Scissors,
  copy: Copy,
  edit: Pencil,
  delete: Trash2,
  icon: ImageIcon,
};

const SHORTCUT_IDS = new Set<string>(["cut", "copy", "paste", "delete"]);

const item = (id: string, label: string, run: () => void, disabled = false): MenuEntry => ({
  type: "item",
  id,
  label,
  icon: ICONS[id] ?? Settings,
  shortcut: SHORTCUT_IDS.has(id) ? shortcutLabel(id as ShortcutId) : undefined,
  destructive: id === "delete",
  run,
  disabled,
});
const divider: MenuEntry = { type: "divider" };

/** Menu composition follows docs/SPEC.md → Context Menus. */
export function buildMenu(menu: MenuState, t: Translate): MenuEntry[] {
  const ui = useUiStore.getState();
  const { index } = useBookmarksStore.getState();
  const searchEnabled = useConfigStore.getState().config.search.enabled;
  const hasClipboard = ui.clipboard !== null && ui.clipboard.ids.length > 0;

  if (menu.kind === "empty") {
    const entries: MenuEntry[] = [
      ...(searchEnabled ? [item("search", t("menu.search"), () => ui.openSearch()), divider] : []),
      item("add-bookmark", t("menu.addBookmark"), () =>
        ui.openDialog({ kind: "bookmark", mode: "add", parentId: menu.folderId }),
      ),
      item("add-folder", t("menu.addFolder"), () =>
        ui.openDialog({ kind: "folder", mode: "add", parentId: menu.folderId }),
      ),
      item("bookmark-manager", t("menu.bookmarkManager"), openBookmarkManager),
    ];
    if (hasClipboard)
      entries.push(
        divider,
        item("paste", t("menu.paste"), () => void paste(menu.folderId)),
      );
    entries.push(
      divider,
      item("shortcuts", t("menu.shortcuts"), () => ui.openDialog({ kind: "shortcuts" })),
      item("settings", t("menu.settings"), () => ui.openSettings()),
    );
    return entries;
  }

  const { ids, targetId } = menu;
  const target = index.get(targetId);
  const single = ids.length === 1;
  const clipboardOps: MenuEntry[] = [
    item("cut", t("menu.cut"), () => cutOrCopy("cut", ids)),
    item("copy", t("menu.copy"), () => cutOrCopy("copy", ids)),
    menu.kind === "folder"
      ? item("paste", t("menu.paste"), () => void paste(targetId), !hasClipboard)
      : item(
          "paste",
          t("menu.paste"),
          () => void paste(target?.parentId ?? "", targetId),
          !hasClipboard,
        ),
  ];
  const editOps: MenuEntry[] = [
    item(
      "edit",
      t("menu.edit"),
      () => ui.openDialog({ kind: menu.kind, mode: "edit", id: targetId }),
      !single,
    ),
    item("delete", t("menu.delete"), () => ui.openDialog({ kind: "delete", ids })),
  ];
  const moveOp = item("move", t("menu.moveTo"), () => ui.openDialog({ kind: "move", ids }));

  if (menu.kind === "folder") {
    const urls = collectUrls(ids.filter((id) => index.get(id)?.url === undefined));
    const none = urls.length === 0;
    const count = urls.length;
    return [
      item("open-folder-tab", t("menu.openFolderNewTab"), () =>
        openUrlsConfirmed([folderPageUrl(targetId)], "tab"),
      ),
      item("open-folder-window", t("menu.openFolderNewWindow"), () =>
        openUrlsConfirmed([folderPageUrl(targetId)], "window"),
      ),
      divider,
      item("open-all", t("menu.openAll", { count }), () => openUrlsConfirmed(urls, "tab"), none),
      item(
        "open-all-window",
        t("menu.openAllWindow", { count }),
        () => openUrlsConfirmed(urls, "window"),
        none,
      ),
      item(
        "open-all-incognito",
        t("menu.openAllIncognito", { count }),
        () => openUrlsConfirmed(urls, "incognito"),
        none,
      ),
      divider,
      ...clipboardOps,
      divider,
      moveOp,
      ...editOps,
    ];
  }

  const urls = collectUrls(ids);
  return [
    item("open-tab", t("menu.openNewTab"), () => openUrlsConfirmed(urls, "tab")),
    item("open-window", t("menu.openNewWindow"), () => openUrlsConfirmed(urls, "window")),
    item("open-incognito", t("menu.openIncognito"), () => openUrlsConfirmed(urls, "incognito")),
    ...(searchEnabled
      ? [
          divider,
          item("search", t("menu.searchEllipsis"), () =>
            ui.openSearch(target?.url ? getHostKey(target.url) : ""),
          ),
        ]
      : []),
    divider,
    ...clipboardOps,
    divider,
    moveOp,
    ...editOps,
    divider,
    item("icon", t("menu.icon"), () => ui.openDialog({ kind: "icon", id: targetId }), !single),
  ];
}

/** Menu for `tile` (or the empty area of `folderId` when there is none) anchored at `x`/`y`. */
function openMenuAt(tile: Element | null, x: number, y: number, folderId: string) {
  const ui = useUiStore.getState();
  const id = tile instanceof HTMLElement ? tile.dataset.nodeId : undefined;
  if (!(tile instanceof HTMLElement) || !id) {
    ui.openMenu({ kind: "empty", x, y, folderId });
    return;
  }
  let ids = ui.selection.ids;
  // A repeated request for the menu already open on this tile keeps what its first one decided.
  const current = ui.menu?.kind === "empty" ? null : ui.menu;
  const createdSelection =
    current?.targetId === id ? current.createdSelection === true : !ids.includes(id);
  if (!ids.includes(id)) {
    ids = [id];
    ui.select(ids);
  }
  ui.openMenu({
    kind: tile.dataset.kind === "folder" ? "folder" : "bookmark",
    x,
    y,
    ids,
    targetId: id,
    createdSelection,
  });
}

/** Opens the matching context menu for a tile or the empty area of a container. */
export function openContextMenu(event: ReactMouseEvent, folderId: string) {
  event.preventDefault();
  const tile = (event.target as Element).closest("[data-node-id]");
  openMenuAt(tile, event.clientX, event.clientY, folderId);
}

/** `Shift+F10` / the Menu key: the tile's menu, anchored at the tile instead of the pointer. */
export function openTileMenu(tile: HTMLElement, folderId: string) {
  const rect = tile.getBoundingClientRect();
  openMenuAt(tile, rect.left + rect.width / 2, rect.top + rect.height * 0.6, folderId);
}
