# Changelog

Releases use calendar versions `YY.M.D.N` (Europe/Moscow date, `N`-th release of the day) and are tagged `vYY.M.D.N`.
Record user-facing changes under `Unreleased`; a release moves them into a new dated section.

## Unreleased

### Highlights

- Updated `README.md` and `README.ru.md` to reflect shipped features, optional online favicon lookup, setup prerequisites, and links to `PRODUCT.md` and `AGENTS.md`.

### Install / update

### Compatibility

### Breaking changes

## 26.12.13.2 - 2026-12-13

### Highlights

- Long dock labels are shortened with "…" inside their tile instead of losing their first letters at the left edge of the dock.

### Install / update

- Download `tessera-v26.12.13.2-mv3.zip` from the GitHub release, unzip it over the folder of the previous version, and press "Reload" on the extension card in `chrome://extensions`; settings, wallpaper, and custom icons stay in the browser profile.

### Compatibility

- Same as 26.12.13.1; permissions are unchanged.

### Breaking changes

- None.

## 26.12.13.1 - 2026-12-13

### Highlights

- Mistakes are easy to take back: delete, move, paste, and edit show a toast with "Undo", and `Cmd/Ctrl+Z` undoes them too (custom icons come back with the bookmark); confirmation dialogs for dangerous actions focus "Cancel".
- Copy also puts the bookmark links on the system clipboard, so they paste into any app; after Cut the top bar shows what is waiting to be pasted.
- Folder menu: "Open folder in new tab/window", the number of links on "Open all" (nested folders included), a confirmation before opening more than 15 tabs, and a "Move to…" dialog with search.
- Keyboard: `/`, `Cmd/Ctrl+K`, or simply typing opens search; arrows, Home/End, Enter, and Space move between and select tiles; `Shift+F10` opens the menu; `?` shows all shortcuts.
- Search shows readable addresses with the match highlighted and, before you type, your recently opened bookmarks.
- Text color "Auto" (the new default) checks how bright the wallpaper is under the top bar, grid, and dock and picks light or dark text; menus and dialogs follow it. The old "From theme" choice becomes "Auto".
- Clearer focus outlines and better text contrast on every theme; animations stay off when the system asks to reduce motion.
- Folders with up to four items show larger previews; an empty folder offers "Add bookmark"; empty root folders are hidden from the switcher; on short screens the dock becomes compact.
- Settings open in their own small browser window, so the grid and dock stay visible and usable while you tweak them; there is one settings window at a time, and changes apply live to every open New Tab page.
- Sharper icons: a high-resolution version from Google's favicon service replaces the browser's small favicon when one exists, and small favicons scale smoothly instead of in blocky pixels (also on Retina screens).
- Settings → Icons → "Icon look": large icons on their own plate fill the whole tile like app icons, the rest sit on a white tile ("Large ones fill"), or every favicon sits on white ("On white"); folder previews also offer "Always fill".
- Settings → Theme → "Icon shape": tile shape (from theme, square, rounded with an adjustable corner radius, or circle) and the shape of the folder icon in folder previews.
- The Icon… dialog makes a tile icon in two clicks from a tile color plus a symbol, an emoji, or a letter.
- The dock follows the grid: same columns and width, at most "Max columns" icons, no horizontal scrolling, and a new "Alignment" setting (centered or left).
- Inside a folder the top bar shows only the breadcrumb trail; Back/Forward and the macOS trackpad swipe step between folders instead of leaving the page.
- Tiles no longer get a gray frame on hover; search has even padding.
- Changing or resetting a tile icon, or refreshing a favicon, updates every open New Tab page at once.
- Saving a bookmark from the toolbar popup no longer undoes settings changed in another window while the popup was open.
- Backups record custom icons by bookmark URL, so they come back after a restore in another browser or profile where bookmark ids differ.
- New brand icon (a glazed mosaic); the New Tab tab itself shows the browser's default tab icon.
- Restoring a damaged backup file no longer deletes the current wallpaper and custom icons: they stay as they were and the error is shown.
- Importing many bookmarks or moving a large selection no longer makes every open New Tab page re-read the whole bookmark tree once per change.
- Cancelling a drag with Escape no longer swallows the next click on a tile.
- Add/edit dialogs and the toolbar popup ignore a second click while saving (no duplicate bookmarks) and show an error when saving fails.

### Install / update

- Download `tessera-v26.12.13.1-mv3.zip` from the GitHub release, unzip it over the folder of the previous version, and press "Reload" on the extension card in `chrome://extensions`; settings, wallpaper, and custom icons stay in the browser profile.
- First install: unzip, open `chrome://extensions`, enable Developer mode, and choose "Load unpacked" on the unzipped folder.

### Compatibility

- Chromium-based browsers with Manifest V3 support; permissions are unchanged since 26.12.11.1.
- A saved "Text color: From theme" setting, including one in an older backup file, is read as "Auto".

### Breaking changes

- None.

## 26.12.11.1 - 2026-12-11

### Highlights

- Visual bookmarks on the New Tab page: a configurable grid of bookmark and folder tiles with dominant favicon colors, folder previews, breadcrumbs, a root folder switcher, and a bottom dock bound to any folder.
- Tile colors follow what covers most of the favicon, so small accents never repaint a tile: mostly-black icons get a graphite tile, and light or dark-monochrome logos get a clean white tile.
- Missing favicons are fetched online: when the browser has no icon for a site (typical for bookmarks never opened in this profile), Tessera asks Google's favicon service, then DuckDuckGo's, once per site and caches the result. Only the site's domain is sent; local and private addresses (`localhost`, `*.local`, `10.*`, `192.168.*`, `chrome://`, `file://`, …) never leave the browser. Turn it off in Settings → Icons → "Fetch missing favicons online".
- Text over any background takes its color and shadow from the theme (`Default Dark` keeps white text, `Default White` keeps dark text), so medium-brightness wallpapers no longer flip labels to black. Settings → Background → "Text color" (From theme / Light / Dark) forces light or dark text when a wallpaper needs it.
- Nine clearly different built-in themes — Default White, Default Dark, Graphite, Midnight, Ocean, Forest, Sunset, Lavender, and Mint — that vary tile shape (square, rounded, round), text contrast, folder previews, the top bar, and the dock, plus custom backgrounds (uploaded image or solid color) with a color filter and blend mode.
- In-place editing: drag-and-drop reordering and moving into folders, multi-selection (`Shift+Click`, marquee), Cut/Copy/Paste, context menus, add/edit/delete dialogs, and custom tile icons.
- Menus, dialogs, search, settings, and the toolbar popup are built on shadcn/ui: every context-menu command has an icon, Cut/Copy/Paste/Delete show their shortcuts (`⌘X`, `⌘C`, `⌘V`, `⌫` on macOS; `Ctrl+X`, `Ctrl+C`, `Ctrl+V`, `Del` elsewhere), and "Delete…" is red; settings use switches, segmented controls, sliders, and drop-down lists.
- Remembered tile colors and favicons carry a cache version: when an update changes how they are computed, the old cache is dropped on the next start, so there is no need to press "Clear cache".
- `Cmd/Ctrl+Click` and middle-click open a bookmark or folder page in a background tab; "open all" works in a new tab, window, or incognito window.
- Instant bookmark search with keyboard navigation and `#folder=<id>` deep links.
- Settings window with live preview for layout, icons, dock, theme, background, search, and language.
- Backup/Restore to a single JSON file that includes settings, the wallpaper, and custom icons; invalid files are rejected with a readable error.
- Toolbar popup to bookmark the current tab into a remembered folder and open settings.
- Russian and English interface, detected from the browser language or chosen manually.

### Install / update

- Download `tessera-v26.12.11.1-mv3.zip` from the GitHub release, unzip it, open `chrome://extensions`, enable Developer mode, and choose "Load unpacked" on the unzipped folder.
- To update later, replace the folder contents with the new release and press "Reload" on the extension card; settings and custom assets stay in the browser profile.

### Compatibility

- Chromium-based browsers with Manifest V3 support; automated tests run in Playwright's Chromium.
- Requests the `bookmarks`, `storage`, `unlimitedStorage`, `favicon`, and `tabs` permissions and replaces the New Tab page.
- The interface font (Geist) ships inside the extension and needs no network.
- Requests site access only to `https://www.google.com/s2/favicons*`, `https://*.gstatic.com/faviconV2*`, and `https://icons.duckduckgo.com/ip3/*`, used solely by the online favicon fallback.

### Breaking changes

- None.
