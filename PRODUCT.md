# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The author and their spouse, as a personal daily tool: the New Tab page they see many times a day in a Chromium browser, used to reach their own bookmarks quickly. Anyone else who likes a clean, carefully designed interface is welcome, but is not a target audience the product is shaped around.

## Product Purpose

Tessera replaces the browser's New Tab page with a fast visual grid of the user's native bookmarks: tiles, folder previews, a bottom dock, context menus, search, and themes. Success means it is comfortable to use every day for its two real users. Store installs, ratings, and growth are not goals.

## Positioning

A personal, non-commercial tool; it is not marketed or sold. What sets it apart, as the repository defines it (inferred from `docs/SPEC.md`, not stated as a pitch):

- Works directly on native `chrome.bookmarks`, so browser sync covers everything without its own server.
- No backend, tracking, or ads; the only network use is the optional favicon lookup that sends only a public hostname.
- Open source under MIT, written clean-room.
- A clean, considered interface without news feeds, widgets, or other clutter.

## Operating Context

Opened as every new tab in Chromium browsers (macOS is the primary environment: `⌘` shortcuts, Retina favicons, trackpad Back/Forward swipes). Used with mouse and keyboard: click, `⌘`-click for background tabs, multi-select, drag-and-drop, context menus, `Esc`, instant search. Settings open in a separate small browser window and apply live to every open New Tab page.

## Capabilities and Constraints

- Full functional scope, roadmap, and out-of-scope list: `docs/SPEC.md`. Measured geometry and theme tokens: `docs/DESIGN_TOKENS.md`.
- Manifest V3; all `chrome.*` access goes through `src/platform/`; `?mock=1` gives a deterministic fixture tree.
- Settings in `chrome.storage.local`, large binaries in IndexedDB; config and backups are Zod-validated.
- UI chrome (menus, dialogs, settings, popup) is shadcn/ui on Base UI + Tailwind 4; the bookmark surface is hand-written CSS driven by theme variables.
- Interface languages: Russian and English.
- Clean-room rule: no code, icons, wallpapers, or theme palettes copied from proprietary extensions.

## Brand Commitments

Name: Tessera. Nine built-in themes that differ in tile shape, text contrast, folders, top bar, and dock, not only background color. Icons are `lucide-react` plus original assets.

## Evidence on Hand

- Mock bookmark fixtures used by `?mock=1` and the visual screenshot runner (`bun run visual` → `.artifacts/`).
- Store icon and promo tile in `docs/store/` (`icon-128.png`, `promo-440x280.png`).
- No testimonials, usage numbers, or user research; do not invent them.

## Product Principles

1. Daily comfort for two real people beats features for an imagined market.
2. The bookmarks are the content; chrome stays quiet and gets out of the way.
3. Instant and local: no waiting, no accounts, no server.
4. Every interaction works by mouse and keyboard the way a browser user already expects.
5. Customization is real (themes, layout, dock, icons) but the defaults must already look right.

## Accessibility & Inclusion

No formal standard required. Baseline: full keyboard operation, readable text contrast on every theme and wallpaper, and respect for reduced-motion preferences.
