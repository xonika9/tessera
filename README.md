# Tessera

**Tessera** is an open-source **Manifest V3** New Tab extension for Chromium browsers that turns your native browser bookmarks into a clean, customizable visual grid and dock.

[Русская версия](README.ru.md)

## Features (Planned & In Progress)

- **Visual Bookmark Grid** — customizable columns, gaps, and tile sizes (`Small`, `Medium`, `Large`) with auto-styled favicon tiles.
- **3×3 Folder Previews** — see folder contents at a glance with customizable translucent backgrounds.
- **Bottom Dock & Top Breadcrumbs** — quick access to a pinned folder plus instant navigation across root folders and subfolders.
- **Full Mouse & Keyboard Workflow** — drag-and-drop reordering and drop-into-folder, context menus (Cut/Copy/Paste, Edit, Delete, Open all), and instant bookmark search.
- **Themes, Wallpapers & Backup** — built-in CSS-variable themes, custom wallpaper with blend filters, and one-click JSON Backup / Restore.
- **Zero External Servers** — uses native `chrome.bookmarks`, `chrome.storage`, and `IndexedDB` locally.

## Development

```bash
bun install
bun run dev        # local preview with mock bookmarks at http://localhost:5173/newtab.html
bun run verify     # typecheck + biome lint + vitest + production MV3 build
bun run test:e2e   # Playwright E2E test loading dist/ in Chromium
bun run visual     # build dist/ and capture screenshots to .artifacts/
bun run pack       # build and zip dist/ into tessera-mv3.zip
```

Load `dist/` via `chrome://extensions` (Developer mode → **Load unpacked**).

## Documentation

- [Product & Technical Spec](docs/SPEC.md)
- [Visual Design Tokens](docs/DESIGN_TOKENS.md)
- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)

## License

[MIT](LICENSE)
