import {
  collectUrls,
  cutOrCopy,
  folderPageUrl,
  openBookmarkManager,
  openUrls,
  paste,
} from "#app/newtab/actions";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { type MenuState, useUiStore } from "#app/newtab/state/ui-store";
import { getHostKey } from "#app/shared/url";

export type MenuEntry =
  | { type: "item"; id: string; label: string; disabled?: boolean; run: () => void }
  | { type: "divider" };

const item = (id: string, label: string, run: () => void, disabled = false): MenuEntry => ({
  type: "item",
  id,
  label,
  run,
  disabled,
});
const divider: MenuEntry = { type: "divider" };

/** Menu composition follows docs/SPEC.md → Context Menus. */
export function buildMenu(menu: MenuState): MenuEntry[] {
  const ui = useUiStore.getState();
  const { index } = useBookmarksStore.getState();
  const hasClipboard = ui.clipboard !== null && ui.clipboard.ids.length > 0;

  if (menu.kind === "empty") {
    const entries: MenuEntry[] = [
      item("search", "Search", () => ui.openSearch()),
      divider,
      item("add-bookmark", "Add bookmark", () =>
        ui.openDialog({ kind: "bookmark", mode: "add", parentId: menu.folderId }),
      ),
      item("add-folder", "Add folder", () =>
        ui.openDialog({ kind: "folder", mode: "add", parentId: menu.folderId }),
      ),
      item("bookmark-manager", "Bookmark Manager", openBookmarkManager),
    ];
    if (hasClipboard)
      entries.push(
        divider,
        item("paste", "Paste", () => void paste(menu.folderId)),
      );
    entries.push(
      divider,
      item("settings", "Settings", () => ui.openSettings()),
    );
    return entries;
  }

  const { ids, targetId } = menu;
  const target = index.get(targetId);
  const single = ids.length === 1;
  const clipboardOps: MenuEntry[] = [
    item("cut", "Cut", () => cutOrCopy("cut", ids)),
    item("copy", "Copy", () => cutOrCopy("copy", ids)),
    menu.kind === "folder"
      ? item("paste", "Paste", () => void paste(targetId), !hasClipboard)
      : item("paste", "Paste", () => void paste(target?.parentId ?? "", targetId), !hasClipboard),
  ];
  const editOps: MenuEntry[] = [
    item(
      "edit",
      "Edit…",
      () => ui.openDialog({ kind: menu.kind, mode: "edit", id: targetId }),
      !single,
    ),
    item("delete", "Delete…", () => ui.openDialog({ kind: "delete", ids })),
  ];

  if (menu.kind === "folder") {
    const urls = collectUrls(ids.filter((id) => index.get(id)?.url === undefined));
    const none = urls.length === 0;
    return [
      item("open-tab", "Open in new tab", () => openUrls([folderPageUrl(targetId)], "tab")),
      item("open-window", "Open in new window", () =>
        openUrls([folderPageUrl(targetId)], "window"),
      ),
      divider,
      item("open-all", "Open all bookmarks", () => openUrls(urls, "tab"), none),
      item("open-all-window", "Open all in new window", () => openUrls(urls, "window"), none),
      item(
        "open-all-incognito",
        "Open all in incognito window",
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
    item("open-tab", "Open in new tab", () => openUrls(urls, "tab")),
    item("open-window", "Open in new window", () => openUrls(urls, "window")),
    item("open-incognito", "Open in incognito window", () => openUrls(urls, "incognito")),
    divider,
    item("search", "Search…", () => ui.openSearch(target?.url ? getHostKey(target.url) : "")),
    divider,
    ...clipboardOps,
    divider,
    ...editOps,
    divider,
    item("icon", "Icon…", () => ui.openDialog({ kind: "icon", id: targetId }), !single),
  ];
}
