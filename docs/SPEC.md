# Tessera — Product & Technical Specification

## Goal

**Tessera** is an open-source, clean-room **Manifest V3** browser extension for Chromium browsers (with Chrome Web Store distribution in mind) that replaces the New Tab page with a fast, visual bookmark grid, folder previews, bottom dock, context menus, and customizable themes.

## Hard Constraints

- **Clean-room implementation:** All source code, icons (`lucide-react` + original SVG/PNG assets), and theme definitions are authored from scratch under the MIT license. Do not copy code, SVGs, or wallpapers from proprietary extensions.
- **No external backend:** All bookmarks live in native `chrome.bookmarks` (so browser sync works automatically). Settings live in `chrome.storage.local`; large binary assets (custom wallpaper, custom tile icons, favicon color cache) live in `IndexedDB`. The only network use is the optional online favicon lookup (on by default, toggle in Settings → Icons), once per public host, cached in `IndexedDB`: Tessera asks Google's favicon service for a high-resolution icon (`sz=128` for the site's `https://<host>/` root, used only when it is at least 1.5× the browser's own favicon, because the browser keeps only blurry 16/32 px favicons), and for a host the browser has no icon for, Google's then DuckDuckGo's regular icon. Only the hostname (as that root URL) is sent, never the bookmark's path, never for local or private addresses (`localhost`, `*.local`, `*.internal`, IP literals such as `127.*`, `10.*`, `192.168.*`, `172.16–31.*`, single-label hosts, `chrome://`, `file://`). These services are the only `host_permissions`.
- **Visual fidelity to agreed tokens:** Follow [`docs/DESIGN_TOKENS.md`](DESIGN_TOKENS.md) for tile proportions, border radii, shadows, context menu geometry, and settings dialog structure.
- **Autonomous verification:** Every UI milestone must be verified via `bun run verify`, `bun run test:e2e`, and visual screenshot inspection (`bun run visual` -> `.artifacts/`).

## Functional Scope (In Scope)

### 1. New Tab Main View

- **Top bar (56 px):**
  - Root bookmark folders switcher (`Bookmarks Bar`, `Other Bookmarks`, `Mobile Bookmarks` — dynamic from `chrome.bookmarks.getTree()`).
  - Breadcrumb trail when inside a subfolder, with click-to-navigate up.
  - Folder navigation is recorded in browser history (`#folder=<id>`), so Back/Forward and the macOS trackpad swipe step between folders instead of leaving the page.
  - Search button (`🔍`) opening instant bookmark search.
- **Bookmark Grid:**
  - Centered responsive grid controlled by `Layout` settings (`maxColumns`, `columnGap`, `rowGap`).
  - **Bookmark tiles:** rounded square styled from the favicon (via MV3 `/_favicon/`; Chrome's blocky nearest-neighbor upscale — always on Retina screens — is shrunk back to the real 16/32 px so the page scales it smoothly and its true size decides whether it may fill a tile, a high-resolution online icon when available, online fallback, pixel analysis + `IndexedDB` cache). `Icons → Icon look`: `Large ones fill` (default) — a large icon (≥ 64 px or vector) on its own opaque plate fills the whole tile like an app icon, with the plate color behind its rounded corners; every other favicon sits at 60% on a white tile; `On white` — every favicon on a white tile. Folder previews have the same choice plus `Always fill`. Clean domain-text tile on a host-derived color when no favicon exists; 2-line centered label underneath with ellipsis.
  - **Folder tiles:** configurable `3x3` (or `2x2`) mini-grid preview of child favicons and nested folders (folder-colored disc with a white folder glyph) on a translucent background (`folderBackgroundColor` + `folderBackgroundOpacity`), or plain folder icon when preview is disabled.
  - **Interactions:** click to open, `Cmd/Ctrl+Click` or middle-click to open in background tab, `Esc` to go up/close overlays, multi-select (`Shift+Click` toggles a tile, or marquee; `Shift`+marquee extends), drag-and-drop to reorder tiles and drop tiles _into_ folders.
- **Bottom Dock (optional):**
  - Bound to a chosen bookmark folder (`dock.folderId`), one row of at most `layout.maxColumns` icons laid out on the grid's own columns (same tile width, gap, and max width; no horizontal scroll), centered or left-aligned under the grid's first column (`dock.align`), optional double-click on dock background to open that folder, background from theme or custom color + opacity.

### 2. Context Menus

Every item has a `lucide-react` icon on the left; Cut/Copy/Paste/Delete show their keyboard shortcut on the right (`⌘X`, `⌘C`, `⌘V`, `⌫` on macOS; `Ctrl+…`, `Del` elsewhere), and `Delete…` uses the destructive style.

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
  - Icon… (pick custom image, or generate one in two clicks from a tile color + a Lucide icon, emoji, or letter; reset/refresh favicon)

### 3. Settings Window (Two-Column, Separate Browser Window)

- Opens from the context menu or the toolbar popup as its own small browser window (`settings.html`), one at a time; changes apply live to every open New Tab page (config through storage, wallpaper/custom icons/favicon cache through a `BroadcastChannel`).

- **Favorites:**
  - `Layout`: sliders with live values for `Max number of columns`, `Column gap`, `Row gap`.
  - `Icons`: `Size` (`Small` / `Medium` / `Large`), `Preview folder contents` toggle + `Grid 3x3` / `2x2` + `Background` color + `Opacity` slider, `Clear cache` button.
  - `Dock`: `Show dock`, `Folder` picker, `Alignment` (`Centered` / `Left`), `Double-click on dock opens folder`, `Background` (`From theme` vs `Color` + `Opacity`).
- **Theme:**
  - Visual theme gallery: 9 built-in CSS-variable themes (Default White, Default Dark, Graphite, Midnight, Ocean, Forest, Sunset, Lavender, Mint) that differ in tile shape (`square` / `rounded` / `circle`), text contrast, folder previews, top bar, and dock — not only in background color.
  - `Icon shape`: tiles `From theme` / `Square` / `Rounded` (+ `Corner radius` 0–40%) / `Circle`, and the shape of the nested-folder icon in folder previews (`Circle` / `Rounded` / `Square`).
  - `Background`: `From theme` / `From file` / `Color` + `Text color` (`From theme` / `Light` / `Dark`, stored as `theme.textColorMode`) + optional `Filter` (`Filter active`, `Color`, `Opacity`, blend mode).
- **Search:**
  - Bookmark search overlay and basic behavior toggles.
- **Backup:**
  - `Backup` (export validated JSON including settings + optional base64 wallpaper & custom icons, each icon tagged with its bookmark URL) and `Restore` (Zod-validated import; custom icons are matched by normalized bookmark URL, so they survive a move to another browser where bookmark ids differ, falling back to the id for older backups).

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
- **Stage 3 — Settings & Packaging:** Complete Settings window (`Layout`, `Icons`, `Dock`, `Theme`, `Background`, `Search`, `Backup/Restore`), Toolbar Popup bookmarking flow, RU/EN localization, Chrome Web Store zip & store screenshots.
