# Tessera — Product & Technical Specification

## Goal

**Tessera** is an open-source, clean-room **Manifest V3** browser extension for Chromium browsers (with Chrome Web Store distribution in mind) that replaces the New Tab page with a fast, visual bookmark grid, folder previews, bottom dock, context menus, and customizable themes.

## Hard Constraints

- **Clean-room implementation:** All source code, icons (`lucide-react` + original SVG/PNG assets), and theme definitions are authored from scratch under the MIT license. Do not copy code, SVGs, or wallpapers from proprietary extensions.
- **No external backend:** All bookmarks live in native `chrome.bookmarks` (so browser sync works automatically). Settings live in `chrome.storage.local`; large binary assets (custom wallpaper, custom tile icons, favicon color cache) live in `IndexedDB`.
- **Visual fidelity to agreed tokens:** Follow [`docs/DESIGN_TOKENS.md`](DESIGN_TOKENS.md) for tile proportions, border radii, shadows, context menu geometry, and settings dialog structure.
- **Autonomous verification:** Every UI milestone must be verified via `bun run verify`, `bun run test:e2e`, and visual screenshot inspection (`bun run visual` -> `.artifacts/`).

## Functional Scope (In Scope)

### 1. New Tab Main View

- **Top bar (56 px):**
  - Root bookmark folders switcher (`Bookmarks Bar`, `Other Bookmarks`, `Mobile Bookmarks` — dynamic from `chrome.bookmarks.getTree()`).
  - Breadcrumb trail when inside a subfolder, with click-to-navigate up.
  - Search button (`🔍`) opening instant bookmark search.
- **Bookmark Grid:**
  - Centered responsive grid controlled by `Layout` settings (`maxColumns`, `columnGap`, `rowGap`).
  - **Bookmark tiles:** colored rounded square with centered circular favicon badge (via MV3 `/_favicon/` + dominant-color extraction + `IndexedDB` cache), or clean domain-text tile when no favicon exists; 2-line centered label underneath with ellipsis.
  - **Folder tiles:** configurable `3x3` (or `2x2`) mini-grid preview of child favicons and nested folder icons on a translucent background (`folderBackgroundColor` + `folderBackgroundOpacity`), or plain folder icon when preview is disabled.
  - **Interactions:** click to open, `Cmd/Ctrl+Click` or middle-click to open in background tab, `Esc` to go up/close overlays, multi-select (`Shift+Click` toggles a tile, or marquee; `Shift`+marquee extends), drag-and-drop to reorder tiles and drop tiles _into_ folders.
- **Bottom Dock (optional):**
  - Bound to a chosen bookmark folder (`dock.folderId`), optional double-click on dock background to open that folder, background from theme or custom color + opacity.

### 2. Context Menus

- **Empty area:**
  - Search
  - Add bookmark / Add folder / Bookmark Manager (`chrome://bookmarks`)
  - Paste (when clipboard has cut/copied items)
  - Settings
- **Folder tile:**
  - Open in new tab / Open in new window
  - Open all bookmarks / Open all in new window / Open all in incognito
  - Cut / Copy / Paste
  - Edit… / Delete…
- **Bookmark tile:**
  - Open in new tab / Open in new window / Open in incognito
  - Search…
  - Cut / Copy / Paste
  - Edit… / Delete…
  - Icon… (pick custom image or reset/refresh favicon)

### 3. Settings Modal (Two-Column macOS-Style Window)

- **Favorites:**
  - `Layout`: sliders with live values for `Max number of columns`, `Column gap`, `Row gap`.
  - `Icons`: `Size` (`Small` / `Medium` / `Large`), `Preview folder contents` toggle + `Grid 3x3` / `2x2` + `Background` color + `Opacity` slider, `Clear cache` button.
  - `Dock`: `Show dock`, `Folder` picker, `Double-click on dock opens folder`, `Background` (`From theme` vs `Color` + `Opacity`).
- **Theme:**
  - Visual theme gallery (built-in CSS-variable themes: Default White, Default Grey, Default Dark, plus curated clean-room palettes).
  - `Background`: `From theme` / `From file` / `Color` + optional `Filter` (`Filter active`, `Color`, `Opacity`, blend mode).
- **Search:**
  - Bookmark search overlay and basic behavior toggles.
- **Backup:**
  - `Backup` (export validated JSON including settings + optional base64 wallpaper & custom icons) and `Restore` (Zod-validated import).

### 4. Toolbar Action Popup

- Compact menu: `Open New Tab`, `Bookmark current tab`, `Settings`.

## Explicitly Out of Scope

- RSS / News reader (`NewsUI`, `News Feed...` context menu item).
- Screensaver / Clock dashboard (`Dash`).
- Custom cloud synchronization server (rely on browser bookmark sync + Backup/Restore JSON).
- Built-in games, link directory, YouTube player, external icon/wallpaper scraping APIs.
- Site-specific icon scraping rules (`youtube.com`, `twitter.com`, `unsplash.com`, `radio.net`).
- "Sort by title" menu action and "Help" submenu.

## Implementation Roadmap

- **Stage 0 (done):** Repository scaffold, MV3 build pipeline, `src/platform/` adapters (Chrome + Mock), Zod config schema, Vitest, Playwright E2E + visual screenshot runner.
- **Stage 1 — Core New Tab Visuals:** Full grid layout with `Layout` tokens, generated favicon tiles with dominant color + fallback, `3x3` folder previews, top bar with breadcrumbs, bottom dock, built-in themes, custom wallpaper + filter.
- **Stage 2 — Interactive Editing & Search:** Drag-and-drop reordering and drop-into-folder, all three context menus, Cut/Copy/Paste, Add/Edit/Delete dialogs, custom Icon dialog, instant bookmark Search overlay, keyboard navigation.
- **Stage 3 — Settings & Packaging:** Complete Settings modal (`Layout`, `Icons`, `Dock`, `Theme`, `Background`, `Search`, `Backup/Restore`), Toolbar Popup bookmarking flow, RU/EN localization, Chrome Web Store zip & store screenshots.
