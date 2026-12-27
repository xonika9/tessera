# Tessera

**Tessera** is an open-source **Manifest V3** New Tab extension for Chromium browsers that turns your native browser bookmarks into a clean, customizable visual grid and dock.

[Русская версия](README.ru.md)

## Features

- **Visual Bookmark Grid** — customizable columns, gaps, tile sizes (`Small`, `Medium`, `Large`), and icon shapes with auto-styled favicon tiles.
- **Folder Previews** — `3×3` or `2×2` mini-grid previews of folder contents with customizable translucent backgrounds.
- **Bottom Dock & Top Breadcrumbs** — quick access to a pinned folder plus instant navigation across root folders and subfolders.
- **Full Mouse & Keyboard Workflow** — drag-and-drop reordering and drop-into-folder, context menus (Cut/Copy/Paste, Move, Edit, Delete, Open all) with Undo (`Cmd/Ctrl+Z`), keyboard navigation (`?` for shortcuts), and instant bookmark search.
- **Themes, Wallpapers & Backup** — 9 built-in CSS-variable themes, custom wallpaper with blend filters and auto text contrast, Russian/English UI, and one-click JSON Backup / Restore.
- **No External Backend** — stores bookmarks, settings, and assets locally in native `chrome.bookmarks`, `chrome.storage`, and `IndexedDB` (optional online favicon lookup sends only public hostnames and can be disabled in Settings).

## Development

Prerequisites: [Bun](https://bun.sh/) and a Chromium-based browser.

```bash
bun install
bun run dev        # local preview with mock bookmarks at http://localhost:5173/newtab.html
bun run verify     # typecheck + biome lint + knip dead-code + vitest + production MV3 build
bun run test:e2e   # Playwright E2E test loading dist/ in Chromium
bun run visual     # build dist/ and capture screenshots to .artifacts/
bun run pack       # build and zip dist/ into tessera-mv3.zip
```

Load `dist/` via `chrome://extensions` (Developer mode → **Load unpacked**).

## Documentation

- [Product Overview](PRODUCT.md)
- [Product & Technical Spec](docs/SPEC.md)
- [Visual Design Tokens](docs/DESIGN_TOKENS.md)
- [Agent Instructions](AGENTS.md)
- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)

## License

[MIT](LICENSE)
