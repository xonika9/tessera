# Changelog

Releases use calendar versions `YY.M.D.N` (UTC date, `N`-th release of the day) and are tagged `vYY.M.D.N`.
Record user-facing changes under `Unreleased`; a release moves them into a new dated section.

## Unreleased

### Highlights

### Install / update

### Compatibility

### Breaking changes

## 27.1.2.1 - 2027-01-02

### Highlights

- Serialized bookmark mutations (`paste`, `deleteNodes`, `dropNodes`, `moveNodes`) with Undo on a shared queue, reading the latest bookmark tree before applying edits so overlapping actions never interleave.
- Enforced custom icon dimension and pixel limits (up to 4,096 px per side and 16,777,216 px total) before full raster decode, and reused `probeImage` during backup image validation; updated `background.sizeError` (English and Russian) to mention the 67 MP total pixel limit.
- Hardened navigation, dialogs, and cross-page state: guarded pending async `history.back()` steps and validated `popstate` entries before updating the history stack; handled `openSettings` follow-up section races and vanished-window recovery; serialized recent-bookmark saves under a cross-page lock (`RECENTS_LOCK`) and deferred out-of-order sync reads; recovered `MoveDialog` and `DeleteDialog` on external deletions (filtering to surviving items in `MoveDialog`) via a shared `useCloseIfMissing` hook across dialogs that restores focus without closing newer dialogs.
- Hardened input and theme edge cases: guarded drag-and-drop and marquee pointer sessions by `pointerId` and against overlapping gestures, blocked global shortcuts during active drags or marquees, routed `Cmd/Ctrl+Z` undo through `resolveEditShortcut`, cleared stale cached backdrop text tone when a wallpaper is missing or unreadable, and rejected malformed hostnames with empty labels (leading/trailing dots or `..`) in `getPublicHost`.
- Improved storage performance: coalesced cold-load favicon cache IndexedDB writes into batched updates (skipping stale generations) and batched `readCustomIcons` with `store.getMany` (deduplicating IDs with per-key fallback).
- Aligned documentation and CI step naming (`CONTRIBUTING.md`, `SECURITY.md`, `docs/SPEC.md`, `.github/workflows/validate.yml`) with `dead-code` checks and current Settings wording, moved build-only `shadcn` into `devDependencies`, and sped up mock-only Playwright E2E specs with a worker-scoped Chromium context, isolated `page.clock` test, and hardened teardown.

### Install / update

- Download `tessera-v27.1.2.1-mv3.zip` from the GitHub release, unzip it over the folder of the previous version, and press "Reload" on the extension card in `chrome://extensions`; settings, wallpaper, and custom icons stay in the browser profile.

### Compatibility

- Same as 26.12.30.1; permissions are unchanged.

### Breaking changes

- None.

## 26.12.30.1 - 2026-12-30

### Highlights

- Long bookmark titles no longer overflow dialog cards or push the dialog footer past the box; multi-item delete lists now keep their bullets and truncate cleanly inside the dialog.

### Install / update

- Download `tessera-v26.12.30.1-mv3.zip` from the GitHub release, unzip it over the folder of the previous version, and press "Reload" on the extension card in `chrome://extensions`; settings, wallpaper, and custom icons stay in the browser profile.

### Compatibility

- Same as 26.12.27.1; permissions are unchanged.

### Breaking changes

- None.

## 26.12.27.1 - 2026-12-27

### Highlights

- Reduced initial New Tab and Popup startup JS by lazy-loading overlays, dialogs, and the popup bookmark form and migrating schema validation to `zod/mini` (−36% gzip on New Tab, −32% gzip on Popup; Vite >500 kB chunk warning resolved).
- Hardened backup, wallpaper, favicon, and URL safety: capped custom icons in backup export/restore with SHA-256 deduplication, bounded wallpaper pixel dimensions and area before full decode, streamed remote favicon reads with post-redirect host validation, locked backup export reads with `ASSETS_LOCK`, and canonicalized bookmarklet detection against control/whitespace characters.
- Fixed UI, focus, and state edge cases: activating existing Settings tabs, keeping focus when entering or emptying a folder, supporting `Cmd/Ctrl` background open on folder search results, restoring native context menu inside dialog inputs, keeping link semantics on bookmarklet tiles, closing edit dialogs if the target node vanishes, preventing revoked wallpaper blob URLs and stale wallpaper upload overwrites, preserving selection on failed/partial delete or move, stabilizing reload history-back navigation, buffering keystrokes while lazy search loads, and honoring IME `Escape` inside dialogs.
- Removed unused UI primitives and CSS tokens, split browser and Node TypeScript configs, added Biome boundary checks (`chrome.*` and relative parent imports), and hardened E2E waits and helpers.
- Favicons stored in IndexedDB are now read on demand only for visible hosts in batched transactions, with a bounded in-memory cache, and folder previews reuse cached or browser-local favicons without starting background online fetches.
- Bumped the derived cache schema to 7 so existing favicons are re-analyzed once to apply the neutral-tile color fix for grey icons with small vivid accents.
- Declared the three favicon providers as honest origin patterns in `host_permissions` (Chromium grants whole-origin access regardless of path) and documented in `SECURITY.md` why those origins are needed and how runtime code restricts requests to the favicon endpoints and redirects.
- Added a `knip` dead-code check to `verify`, a 7-day dependency release cooldown in `bunfig.toml`, weekly Dependabot updates for Bun and GitHub Actions, and a weekly `bun audit` workflow.

### Install / update

- Download `tessera-v26.12.27.1-mv3.zip` from the GitHub release, unzip it over the folder of the previous version, and press "Reload" on the extension card in `chrome://extensions`; settings, wallpaper, and custom icons stay in the browser profile.

### Compatibility

- The first start after updating rebuilds the derived favicon cache once (`CACHE_SCHEMA_VERSION` 7); settings, wallpaper, and custom icons are kept.
- `host_permissions` lists the same three favicon provider origins (`https://www.google.com/*`, `https://*.gstatic.com/*`, `https://icons.duckduckgo.com/*`); other permissions are unchanged.

### Breaking changes

- None.

## 26.12.25.1 - 2026-12-25

### Highlights

- Pinned dependency version ranges in `package.json` to match `bun.lock` (resolved package versions are unchanged) and resolved the newly enabled Biome React lint checks.
- Replaced the broad `tabs` permission with `activeTab`, limiting tab metadata access to the active tab when the toolbar popup is opened.
- Disabled Zod JIT compilation so extension pages load with zero Manifest V3 Content Security Policy violations.
- Rejected new or changed `javascript:` bookmarklets in the bookmark dialog (existing ones can still be renamed), omitted `href` on existing bookmarklet tiles (`Enter` still acts as a click on them), and skipped bookmarklets instead of aborting when opening a folder in a new or incognito window.
- Excluded macOS metadata files from MV3 release archives, pinned Bun 1.5.0, and added timeouts to CI workflows.

### Install / update

- Download `tessera-v26.12.25.1-mv3.zip` from the GitHub release, unzip it over the folder of the previous version, and press "Reload" on the extension card in `chrome://extensions`; settings, wallpaper, and custom icons stay in the browser profile.

### Compatibility

- The `tabs` permission is replaced with `activeTab`; the other permissions are unchanged.

### Breaking changes

- None.

## 26.12.23.1 - 2026-12-23

### Highlights

- Undo keeps working through chains of edits: after a deleted bookmark or folder is restored, earlier moves, deletes, and pastes that involved it can still be undone, and an undo that changes nothing is reported as failed instead of "Undone".
- Undoing a paste no longer deletes bookmarks you added to the pasted folder afterwards: the folder is kept and a message says so.
- If undoing a delete fails partway, Undo stays available and continues where it stopped, without duplicates; a custom icon that cannot be restored no longer interrupts the rest.
- Finishing a cut-and-paste no longer discards something you copied or cut in the meantime.
- Settings saved from several Tessera windows at once no longer overwrite each other, including the folder remembered by the toolbar popup.
- Choosing wallpapers quickly one after another keeps the last one, and the previous wallpaper comes back if the settings cannot be saved.
- Restoring a backup keeps custom icons when three or more bookmarks share a URL, rejects oversized files and images with a clear message, and no longer collides with icon or wallpaper changes in other windows.
- The Settings window no longer opens partly off-screen when the browser window sits at the edge of the screen.
- Favicons recover after being offline or once the browser learns the site's icon, instead of staying a text tile.
- Browser Back works after a reload or a visit to another site: it returns to the right folder and keeps the selected top-level folder.
- Hiding or narrowing the dock drops its hidden tiles from the selection, so menus and drags only affect visible bookmarks.
- Letter icons work for titles that start with an emoji.
- A bookmark or folder dialog that finishes saving late no longer closes a newer dialog.
- Recently opened bookmarks are no longer lost when their list is slow to load or cannot be read.
- Failures to clear the favicon cache or open Settings now show a message.
- Online favicon lookup skips more reserved private hostnames.
- Internal code and tests were simplified.

### Install / update

- Download `tessera-v26.12.23.1-mv3.zip` from the GitHub release, unzip it over the folder of the previous version, and press "Reload" on the extension card in `chrome://extensions`; settings, wallpaper, and custom icons stay in the browser profile.

### Compatibility

- Same as 26.12.16.1; permissions are unchanged.

### Breaking changes

- None.

## 26.12.16.1 - 2026-12-16

### Highlights

- The Settings window now opens centered over the active browser window (falling back to the current screen work area when no normal window is focused).

- Updated `README.md` and `README.ru.md` to reflect shipped features, optional online favicon lookup, setup prerequisites, and links to `PRODUCT.md` and `AGENTS.md`.
- Partial delete failures keep Undo for the bookmarks that were actually removed, and deleting a selection with nested or duplicate items only deletes and confirms the top-level roots.
- Restoring a backup replaces wallpaper and custom icons in one step, keeps the previous images and settings if the restored settings cannot be saved, and says if recovering the previous images failed.
- The demo page (`?mock=1`) now keeps its sample assets, cached text tone, and cross-page messages separate from real user data, so restoring a backup or editing assets in the demo cannot erase the real wallpaper or custom icons.
- Turning off "Fetch missing favicons online" now cancels favicon downloads already in progress, without trying the second service or writing their late results to the cache; turning it back on fetches them again.
- A malformed color in saved settings no longer resets every setting to defaults: only the bad field falls back, valid settings (including disabled toggles) stay intact, and backups with invalid colors are rejected with the field name.
- Online favicon lookup no longer sends `.onion`, `.i2p`, `.test`, `.invalid`, or `.example` hostnames to third-party favicon services.
- When settings or bookmarks can't be read at startup, New Tab, Settings, and the popup now show a localized message with a Retry button instead of staying blank; retrying never overwrites stored settings.
- Undo now removes partial folder copies left behind when a paste fails partway, and keeps the clipboard ready for another try.
- When moving several bookmarks fails partway through, the ones already moved can still be undone from the toast, and the cut clipboard keeps only the items that did not move.
- Moved or externally deleted bookmarks are pruned from the selection and cut clipboard, so Delete only acts on what is still visible.
- Restoring a backup now verifies that its wallpaper and custom icons decode as images before replacing current data, and exported image data URLs drop extra MIME parameters such as `charset`.
- Saving a bookmark from the toolbar popup no longer creates duplicates on a rapid double-submit, and a warning appears when the bookmark was saved but the folder preference could not be stored.
- If saving a setting fails, the changed control returns to the saved value and Settings shows an error instead of leaving an unsaved value on screen.
- Config reads that finish out of order or after a page closes no longer overwrite newer settings from another Tessera page.
- Moving or copying a folder together with selected items inside it now processes the folder and its descendants once, keeping moved children inside their folder and avoiding duplicate copies.
- Backup restore keeps distinct custom icons for bookmarks that share the same URL, and rejects ambiguous icon conflicts without touching existing data.
- Undoing a deleted folder now rebinds the dock folder, popup's saved folder, and pending rename/URL edits to the restored bookmarks' new IDs, without overriding a dock folder the user picked in the meantime.
- Pressing Undo twice quickly now applies the undos one after another, so the bookmarks end up in the expected earlier state.
- Backup and Restore in Settings disable both buttons while an operation is running, ignore overlapping clicks, and show a localized error if creating a backup fails.
- Uploading a corrupted or unreadable wallpaper no longer replaces the working background or shows a false success; an error is shown, the existing wallpaper and its filename stay intact, and a later valid upload still works.
- The toolbar popup recovers from a temporary failure to load folders or read the current tab: it shows a localized error with Retry, keeps a title you already typed, and falls back to an available folder when the remembered one no longer exists.
- Opening a link or a group of pages no longer fails silently: if the browser refuses a link, the other tabs still open and a notice says how many links could not be opened.
- Opening a folder that was moved or deleted keeps the breadcrumbs, URL, and Back/Forward history in sync, and bookmark links can no longer be opened as folders via the URL hash.
- If the bookmark behind the Icon… dialog is deleted in another tab, the dialog closes instead of leaving search and keyboard shortcuts blocked.
- Opening a mixed selection of folders and bookmarks now includes the whole selection from either a folder or a bookmark menu, counts each bookmark once, and keeps distinct bookmarks that share a URL.
- Dropping a dragged tile in a row gap or the top padding of the grid now places it on the nearest row and horizontal slot; the drop target is recomputed on release after scrolling or when leaving the grid.
- Marquee selection now follows scrolled content, ignores drags that start on buttons or inputs, and cleanly cancels with Escape, window blur, or pointer cancellation.
- `Cmd/Ctrl+A`, `X`, `C`, and `V` now work on non-Latin keyboard layouts such as Russian.
- The dock keeps its Tab stop on a visible tile after narrowing the window, so keyboard navigation no longer lands on a hidden overflow tile.
- Keyboard navigation: `Left`/`Right` stay on the current row at its edges instead of wrapping into adjacent rows.
- Opening a folder from search now moves focus to its first bookmark, so arrow keys work immediately even when the folder is on another branch.
- Context menus that are taller than the window now scroll with the mouse wheel instead of closing, while a wheel tick outside the menu still dismisses it.
- In narrow windows, root folder tabs scroll horizontally within the top bar instead of pushing Paste, clear, and Search off-screen.
- Custom icons no longer show stale images when an icon is replaced or deleted while the page is loading, and a failed icon cache read retries on the next attempt.
- Upgrading the favicon color cache after an update is now atomic, so opening several New Tab pages at once can no longer wipe freshly cached favicons.
- Online favicon lookup now rejects invalid response headers before reading the body, verifies that raster icons decode, and falls back to the second provider when the first returns a corrupted image or fails.
- Low-resolution favicons cached while "Load sharp and missing favicons online" was off are upgraded once when that setting is enabled later; if no sharper icon exists, the cached icon stays.
- Refreshing a favicon no longer lets a stale in-flight lookup overwrite the new icon or its stored cache entry.
- Opening Settings twice in quick succession now reuses a single settings window instead of creating duplicates, and recovers if the existing settings window closes while being focused.
- Local services on different ports (for example `localhost:3000` and `localhost:5173`) now keep separate cached favicons instead of sharing one icon.
- Middle-clicking a bookmark in the grid or dock now adds it to "Recently opened" in search, just like a normal click.
- Multi-word searches now rank bookmarks whose title contains every query word above bookmarks that match only by URL, while keeping exact-phrase matches first.
- Copying and pasting bookmarks or folders now copies their custom icons to the pasted copies, and undoing a paste removes only the copies' icons while keeping the originals.
- Toasts now sit just above the dock at any icon size or viewport height (and near the bottom edge when the dock is hidden), and stay open while either the pointer or keyboard focus is on them.
- The confirmation before opening many tabs now focuses "Cancel", so a stray Enter does not open dozens of tabs.
- Dragging a tile near the top or bottom edge of a long folder now scrolls the grid, so off-screen positions can be reached in one gesture while the drop target follows the tiles under the pointer.
- Cancelling a drag with Escape no longer swallows the next click when the window loses focus or the pointer gesture is cancelled.
- Folders with an empty or whitespace-only name now show a localized fallback label ("Untitled folder" / "Папка без названия") on tiles, breadcrumbs, search results, and folder pickers without renaming the folder in the browser.
- The New Tab page title now follows the selected interface language ("New Tab" / "Новая вкладка") instead of always staying in English.
- Tiles with a custom icon no longer fetch the site's favicon in the grid, folder previews, or search; clearing the custom icon loads the normal favicon as before.
- Tiles show the browser's local favicon immediately while a sharper online version loads, then upgrade if a larger icon arrives.
- The New Tab page loads the icon designer dialog only when opened, reducing startup JavaScript.
- Search over large bookmark collections is faster on repeated queries while keeping the same ranking and folder paths.
- Dragging tiles in large folders stays smoother because drop-target hit-testing now runs at most once per animation frame while the drag ghost still follows the pointer.
- Added an automated test covering batched bookmark refresh events during browser bookmark import, so the new tab page waits for an import to finish and reloads once.
- Release checks now verify that every manifest locale message is present and non-empty, and that referenced icons and newtab/popup HTML entry files exist.
- Release checks and release note extraction now reject duplicate `## Unreleased` headings, duplicate release version headings, and duplicate subsections within a release section.
- Moved the extension service worker's `chrome.runtime.onInstalled` registration behind `src/platform/`; behavior is unchanged.

### Install / update

- Download `tessera-v26.12.16.1-mv3.zip` from the GitHub release, unzip it over the folder of the previous version, and press "Reload" on the extension card in `chrome://extensions`; settings, wallpaper, and custom icons stay in the browser profile.

### Compatibility

- Same as 26.12.13.2; permissions are unchanged.

### Breaking changes

- None.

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
