# Changelog

Releases use calendar versions `YY.M.D.N` (Europe/Moscow date, `N`-th release of the day) and are tagged `vYY.M.D.N`.
Record user-facing changes under `Unreleased`; a release moves them into a new dated section.

## Unreleased

### Highlights

### Install / update

### Compatibility

### Breaking changes

## 26.12.11.1 - 2026-12-11

### Highlights

- Visual bookmarks on the New Tab page: a configurable grid of bookmark and folder tiles with dominant favicon colors, folder previews, breadcrumbs, a root folder switcher, and a bottom dock bound to any folder.
- Eleven built-in themes plus custom backgrounds (uploaded image or solid color) with a color filter and blend mode.
- In-place editing: drag-and-drop reordering and moving into folders, multi-selection (`Shift+Click`, marquee), Cut/Copy/Paste, context menus, add/edit/delete dialogs, and custom tile icons.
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

### Breaking changes

- None.
