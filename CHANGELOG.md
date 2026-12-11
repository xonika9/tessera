# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Stage 3 settings window (two-column, live preview): Layout sliders, Icons (size, folder preview, grid, background, opacity, clear cache), Dock (visibility, folder picker, double-click, background), Theme gallery with background reset, Background (`theme` / `file` / `color`, filter with blend mode), Search toggles, and Language.
- Backup/Restore: downloads a `BackupPayloadSchema` JSON with config, wallpaper, and custom icons as base64; restore validates via `parseBackupJson` and reports readable errors.
- Toolbar popup: "Bookmark current tab" into a chosen folder (remembered), "Settings" opens `newtab.html#settings`.
- RU/EN localization of the whole UI with automatic detection (`chrome.i18n.getUILanguage()`), a manual switch, and localized manifest strings (`_locales`).

- Stage 2 interactive editing: pointer-based drag-and-drop (reorder, drop into folders and breadcrumbs), multi-selection (`Cmd/Ctrl+Click`, `Shift+Click`, marquee), and keyboard shortcuts (`Delete`, `Cmd/Ctrl+A/X/C/V`).
- Context menus for empty area, folders, and bookmarks; Cut/Copy/Paste clipboard; open in new tab/window/incognito and "open all" through `platform.tabs.openMany`.
- Modal dialogs for adding/editing bookmarks and folders, delete confirmation, and custom tile icons stored in IndexedDB.
- Instant bookmark search overlay with keyboard navigation; `#folder=<id>` deep links.
- Stage 1 New Tab visuals: bookmark grid driven by `Layout` (`maxColumns`, `columnGap`, `rowGap`) and `Icons` (`small` / `medium` / `large`) settings.
- Bookmark tiles with dominant favicon color (cached per host in IndexedDB), circular favicon badge, and domain-text fallback when the browser has no favicon.
- Folder tiles with `3x3` / `2x2` content previews (custom background + opacity) or a plain folder icon.
- Folder navigation: root folder switcher, breadcrumbs, `Esc` to go up, `Cmd/Ctrl+Click` and middle-click to open in a background tab.
- Bottom dock bound to a configured folder, with double-click-to-open and theme or custom background.
- Eleven built-in CSS-variable themes (light, grey, dark, colorful) and a background layer (`theme` / `file` / `color`) with color filter and blend mode.
- Expanded mock fixture tree, E2E coverage for navigation/dock/config, and additional visual screenshots.
- Initial Manifest V3 scaffold (`Bun`, `Vite`, `React`, `TypeScript`, `Tailwind CSS 4`, `Biome`, `Vitest`, `Playwright`).
- Platform adapter layer (`src/platform/`) with real `chrome.*` MV3 backend and deterministic mock backend for dev and automated visual checks.
- Versioned Zod config and Backup/Restore schema (`src/shared/config.ts`).
- Specification (`docs/SPEC.md`), visual design tokens (`docs/DESIGN_TOKENS.md`), and GitHub Actions workflows for CI validation and Chrome Web Store release packaging.

### Changed

- `Cmd/Ctrl+Click` and middle-click open a bookmark (or a folder page) in a background tab; multi-selection uses `Shift+Click` and the marquee (`Shift`+marquee extends it).
- Search results honor the `openInNewTab` setting; hiding search removes the top-bar button and menu items.

### Fixed

- `bun run pack` recreates `tessera-mv3.zip` from scratch instead of appending stale hashed assets from earlier builds.
- Top bar centers the folder switcher, breadcrumbs, and search button; the favicon badge is translucent (`rgba(255, 255, 255, 0.6)`).
