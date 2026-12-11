# Tessera — Visual Design Tokens

Measured visual proportions and surface tokens for the clean-room UI so menus, tiles, dialogs, and settings match the expected ergonomics.

## Typography

- **Font family:** `"Roboto", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- **Tile label:** `12px`, `line-height: 15px`, centered, 2-line clamp (`-webkit-line-clamp: 2`), `text-overflow: ellipsis`, `margin-top: 7px`. The label box is wider than the tile by `min(columnGap × 0.7, 40px)` (half on each side) so short two-word titles stay on one line.
- **Text on the background:** labels, the top bar, and the dock use `--theme-text-shadow` (dark text themes: `none`; white text: `0 1px 2px rgba(0,0,0,.45), 0 0 8px rgba(0,0,0,.28)`). On a solid-color or uploaded background the text switches to white or `#202124`, whichever contrasts more with the (filtered) average background; dark text on a wallpaper gets a soft white halo.
- **Context menu:** `13px`, `line-height: 200%` (~`26px` per row).
- **Settings UI:** `12px`–`13px` body, `24px`–`28px` light section heading.

## Bookmark Tile Geometry

- **Icon size (`--bookmark-icon-size`):**
  - `small`: `64px`
  - `medium` (default): `80px`
  - `large`: `96px`
- **Tile outer box:** `width: calc(var(--bookmark-icon-size) + 40px)`, `height: calc(var(--bookmark-icon-size) + 60px)` (for `80px` icon -> `120px × 140px`).
- **Tile radius:** `--theme-icon-border-radius` (default `7px`; rounded themes may use `12px`–`16px` or `50%`).
- **Tile shadow:** `filter: var(--theme-icon-filter)` (default `drop-shadow(3px 3px 3px rgba(24, 34, 66, 0.1))`).
- **Default layout gaps:** `maxColumns: 9`, `columnGap: 46px`, `rowGap: 16px`.
- **Single bookmark badge:** tile tone chosen from the favicon by pixel area (`pickTileStyle` in `src/shared/color.ts`):
  - `color`: dominant hue by area (small accents never win) + centered circular light disc (~55% of tile width) containing the favicon;
  - `dark`: graphite `#0e0e0e`–`#1a1a1a` matched to the icon's own black, bare favicon at 50%;
  - `light`: `#ffffff` with a `1px` inset hairline, bare favicon at 50%;
  - clean text badge of the domain stem when no favicon is available.
- **Folder preview (`3x3`):** translucent rounded square (`rgba(255, 255, 255, 0.85)` by default) with `6px` inner padding and `3x3` grid of mini favicons / nested folders drawn as a `--theme-icon-folder-background-color` disc (default `#e91e63`) with a white folder glyph at 54%.

## Top Navigation Bar

- **Height:** `56px`, horizontal padding `25px`, centered inline-flex items (`height: 20px`, `line-height: 20px`, `font-weight: 500`), translucent background `var(--theme-overlay-color)`, `text-shadow: var(--theme-text-shadow)`.
- **Active vs inactive root tab:** active `font-weight: 600`, opacity `1`; inactive opacity `0.78` (hover `1`). The current breadcrumb is `600`. Root tabs reserve their bold width so switching does not shift the row.

## Bottom Dock

- **Background:** `var(--theme-dock-background-color)` (default `rgba(34, 44, 63, 0.12)`), subtle top shadow `0 0 4px 4px rgba(0, 0, 0, 0.03)`.
- **Behavior:** centered horizontal row of tiles from configured dock folder, spaced by the grid's `columnGap` so dock and grid share one rhythm; double-click on dock opens folder.

## Context Menu

- **Surface:** `#ffffff`, text `#000000`, `border-radius: 2px`, `padding: 10px 0`, `min-width: 180px`, subtle elevation shadow (`0 4px 16px rgba(0, 0, 0, 0.18)`).
- **Menu item:** `padding: 0 40px 0 19px`, hover `#f0f0f0`, active `#e0e0e0`.
- **Divider:** `1px solid #eeeeee`, vertical margin `6px 0`.

## Dialogs & Settings Window

- **Dialog surface:** `#ffffff`, `border-radius: 6px`, `box-shadow: 7px 7px 5px rgba(0, 0, 0, 0.3)`, top `7px` accent stripe `#3367d6`, backdrop `rgba(0, 0, 0, 0.6)`, `min-width: 340px`.
- **Settings window:** two-column layout:
  - Left sidebar: `width: 200px`, background `#f8f9fa`, right border `1px solid #edeeef`, `padding-top: 30px`, active section text `#3367d6`.
  - Right pane: background `#ffffff`, primary buttons & sliders accent `#3367d6` / `#4267d6`.
