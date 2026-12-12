import {
  AppWindow,
  BookmarkPlus,
  ClipboardPaste,
  Copy,
  FolderPlus,
  ImageIcon,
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
  openUrls,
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

/** Item ids whose global keyboard shortcut is shown on the right of the menu row. */
type ShortcutId = "cut" | "copy" | "paste" | "delete";

const isMac = () =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

/** Shortcut labels for the shortcuts `App.tsx` handles (`⌘X` on macOS, `Ctrl+X` elsewhere). */
export function shortcutLabel(id: ShortcutId, mac = isMac()): string {
  if (id === "delete") return mac ? "⌫" : "Del";
  const key = { cut: "X", copy: "C", paste: "V" }[id];
  return mac ? `⌘${key}` : `Ctrl+${key}`;
}

const ICONS: Record<string, LucideIcon> = {
  search: Search,
  "add-bookmark": BookmarkPlus,
  "add-folder": FolderPlus,
  "bookmark-manager": Library,
  paste: ClipboardPaste,
  settings: Settings,
  "open-tab": SquareArrowOutUpRight,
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

  if (menu.kind === "folder") {
    const urls = collectUrls(ids.filter((id) => index.get(id)?.url === undefined));
    const none = urls.length === 0;
    return [
      item("open-tab", t("menu.openNewTab"), () => openUrls([folderPageUrl(targetId)], "tab")),
      item("open-window", t("menu.openNewWindow"), () =>
        openUrls([folderPageUrl(targetId)], "window"),
      ),
      divider,
      item("open-all", t("menu.openAll"), () => openUrls(urls, "tab"), none),
      item("open-all-window", t("menu.openAllWindow"), () => openUrls(urls, "window"), none),
      item(
        "open-all-incognito",
        t("menu.openAllIncognito"),
        () => openUrls(urls, "incognito"),
        none,
      ),
      divider,
      ...clipboardOps,
      divider,
      ...editOps,
    ];
  }

  const urls = collectUrls(ids);
  return [
    item("open-tab", t("menu.openNewTab"), () => openUrls(urls, "tab")),
    item("open-window", t("menu.openNewWindow"), () => openUrls(urls, "window")),
    item("open-incognito", t("menu.openIncognito"), () => openUrls(urls, "incognito")),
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
    ...editOps,
    divider,
    item("icon", t("menu.icon"), () => ui.openDialog({ kind: "icon", id: targetId }), !single),
  ];
}

/** Opens the matching context menu for a tile or the empty area of a container. */
export function openContextMenu(event: ReactMouseEvent, folderId: string) {
  event.preventDefault();
  const ui = useUiStore.getState();
  const tile = (event.target as Element).closest<HTMLElement>("[data-node-id]");
  const id = tile?.dataset.nodeId;
  if (!tile || !id) {
    ui.openMenu({ kind: "empty", x: event.clientX, y: event.clientY, folderId });
    return;
  }
  let ids = ui.selection.ids;
  if (!ids.includes(id)) {
    ids = [id];
    ui.select(ids);
  }
  ui.openMenu({
    kind: tile.dataset.kind === "folder" ? "folder" : "bookmark",
    x: event.clientX,
    y: event.clientY,
    ids,
    targetId: id,
  });
}
