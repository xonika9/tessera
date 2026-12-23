# Tessera — Visual Design Tokens

Measured visual proportions and surface tokens for the clean-room UI so menus, tiles, dialogs, and settings match the expected ergonomics.

The page has two layers:

- **Bookmark surface** (grid, tiles, `3x3` folder previews, top bar, dock): hand-written CSS in `src/shared/styles.css`, driven only by the `--theme-*` variables of the active theme (`src/shared/themes.ts`).
- **UI chrome** (context menus, dialogs, search, settings, toolbar popup): [shadcn/ui](https://ui.shadcn.com) components on Base UI + Tailwind 4 (`components.json`, style `base-nova`, base color `neutral`, icons `lucide`) in `src/components/ui/`. The chrome uses shadcn's own spacing, radii (`--radius: 0.625rem`), focus rings (`ring-3 ring-ring/50`), and open/close animations (`tw-animate-css`); do not add custom CSS for controls — compose components and change `cva` variants instead.

## Typography

- **Font family:** `--font-sans` = `"Geist Variable", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` (Geist is bundled from `@fontsource-variable/geist`, so the extension works offline).
- **Tile label:** `12px`, `line-height: 15px`, centered, 2-line clamp (`-webkit-line-clamp: 2`), `text-overflow: ellipsis`, `margin-top: 7px`. The label box is wider than the tile by `min(columnGap × 0.7, 40px)` (half on each side) so short two-word titles stay on one line.
- **Text on the background:** labels, the top bar, and the dock use `--theme-text-color` and `--theme-text-shadow`. `theme.textColorMode` decides them (`auto` by default; configs saved with the old value `theme` are read as `auto`):
  - `auto`: on the theme's own background, the selected theme's color and shadow (`Default Dark` → white text with `0 1px 2px rgba(0,0,0,.45), 0 0 8px rgba(0,0,0,.28)`; `Default White` → `#202124`, no shadow). On an uploaded wallpaper or a solid color the page measures the background as rendered (wallpaper cover-fitted to the viewport, filter and its blend mode applied) on a downscaled canvas (`src/newtab/theme/backdrop-tone.ts`), averages the relative luminance under three bands (top bar `56px`, grid, dock `~128px`), and picks whichever of `#ffffff` / `#202124` has the better worst-band contrast (equal at luminance ≈ `0.21`; a tie goes to light) with the `light` or `dark` shadow rules below. The thumbnail is decoded once per upload, the choice is recomputed only when the wallpaper, color, filter, dock visibility, or viewport (debounced) change, and the last choice is remembered in `localStorage` so a new tab does not flash the wrong color;
  - `light`: `#ffffff` with the dark shadow above;
  - `dark`: `#202124`; on an uploaded or solid-color background it gets a soft white halo (`0 0 6px rgba(255,255,255,.7), 0 0 2px rgba(255,255,255,.5)`), on the theme's own background no shadow.
- **Color scheme:** `<html>` gets the shadcn `.dark` class and `color-scheme: dark` when the text over the background is light (a dark/color theme under `auto`, a dark wallpaper, or forced `light`), otherwise `color-scheme: light`. Menus, dialogs, search, toasts, the drag ghost (`--popover` / `--primary` tokens), scrollbars, and form controls follow. The settings window and the toolbar popup stay light surfaces independent of the theme.
- **Label weight:** `--theme-label-font-weight` (`400`, or `500` for themes with thinner contrast).
- **Context menu, dialogs, settings:** shadcn defaults — `text-sm` (`14px`) rows and controls, `text-xs` (`12px`) hints and shortcuts, `text-xl` semibold settings section titles.

## Bookmark Tile Geometry

- **Icon size (`--bookmark-icon-size`):**
  - `small`: `64px`
  - `medium` (default): `80px`
  - `large`: `96px`
- **Tile outer box:** `width: calc(var(--bookmark-icon-size) + 40px)`, `height: calc(var(--bookmark-icon-size) + 60px)` (for `80px` icon -> `120px × 140px`).
- **Tile radius:** `--theme-icon-border-radius`; every theme declares a `shape`: `square` (`3px`–`4px`), `rounded` (`7px`–`18px`), or `circle` (`50%`).
- **Tile shadow:** `filter: var(--theme-icon-filter)` (default `drop-shadow(3px 3px 3px rgba(24, 34, 66, 0.1))`).
- **Tile hover:** `background-color: var(--theme-overlay-color-hover)` on the tile box (grid and dock; `120ms` ease), only on hover-capable pointers and not while dragging; a selected tile keeps its selection tint, the focus ring is unaffected.
- **Default layout gaps:** `maxColumns: 9`, `columnGap: 46px`, `rowGap: 16px`.
- **Bookmark tile rendering** (`faviconLayout` in `src/newtab/favicon/favicon-visual.ts`, exposed as `data-layout`):
  - `plain`: the bare favicon at `60%` of the tile on `#ffffff` with a `1px` inset hairline (`rgba(32, 33, 36, 0.08)`);
  - `full`: a large icon (at least `64px`, or vector) on its own opaque plate fills the whole tile, with the plate's edge color behind the rounded corners. Used by the `adaptive` tile style (default); the `plain` tile style draws every favicon as `plain`;
  - no favicon: white domain-stem text badge on a color derived from the host (`fallbackColorForHost`);
  - `pickTileStyle` (`src/shared/color.ts`) classifies the favicon by pixel area as `color`, `dark`, or `light`. The tone is exposed as `data-tone` and does not tint `plain` tiles.
- **Scroll area:** `.main` reserves the scrollbar gutter on both sides (`scrollbar-gutter: stable both-edges`) so grid and dock columns share one center, and the last row fades out over the bottom `28px` (`mask-image`, inside the `32px` bottom padding, so it is fully opaque at the end of the scroll).
- **Folder preview (`3x3`):** translucent square (`rgba(255, 255, 255, 0.85)` by default) with `8px` inner padding and `3x3` grid of mini favicons / nested folders drawn as a `--theme-icon-folder-background-color` disc (default `#e91e63`) with a white folder glyph at 54%. Its corners use `--theme-folder-border-radius` (never `50%`, so circle themes do not clip the grid) and its outline `--theme-folder-box-shadow`. Sparse folders do not use the full grid (`planFolderPreview`): up to four children draw a centered `2x2` (a third child sits centered under the pair), a single child one centered cell at `52%` width; the `Grid 3x3 / 2x2` setting only decides folders with five or more.

## Top Navigation Bar

- **Height:** `56px`, horizontal padding `25px`, centered inline-flex items (`height: 20px`, `line-height: 20px`, `font-weight: 500`), translucent background `var(--theme-overlay-color)`, separator `var(--theme-topbar-box-shadow)`, optional frosted glass `var(--theme-topbar-backdrop-filter)`, `text-shadow: var(--theme-text-shadow)`.
- **Active vs inactive root tab:** active `font-weight: 600`, opacity `1`; inactive opacity `0.9` (hover `1`). Inside a folder the root tabs are hidden and only the breadcrumb trail (root › … › current) is shown; the current breadcrumb is `600`. Root tabs reserve their bold width so switching does not shift the row.

## Bottom Dock

- **Background:** `var(--theme-dock-background-color)` (default `rgba(34, 44, 63, 0.12)`), edge `var(--theme-dock-box-shadow)` (default subtle shadow `0 0 4px 4px rgba(0, 0, 0, 0.03)`, hairline `inset 0 1px 0 …` in flat themes), optional glass `var(--theme-dock-backdrop-filter)`.
- **Compact dock:** when the viewport is shorter than `800px` the dock icons shrink to `64px` (never larger than the grid's icon size) and the dock padding tightens to `4px 25px 2px`; icons stay centered on the grid's columns (grid-width tracks, or a wider gap in a centered row).
- **Behavior:** centered horizontal row of tiles from configured dock folder, spaced by the grid's `columnGap` so dock and grid share one rhythm; double-click on dock opens folder.
- **Toast placement:** fixed `16px` above the dock's measured height (`--dock-height`, updated on resize); with the dock hidden it sits `16px` from the viewport bottom. Hover and keyboard focus pause its auto-dismiss independently.

## Built-in Themes

| Theme                  | Kind  | Tile shape                | Text                        | Folders                                  | Top bar / dock              |
| ---------------------- | ----- | ------------------------- | --------------------------- | ---------------------------------------- | --------------------------- |
| Default White          | light | rounded `8px`             | `#202124`, no shadow        | pink discs, hairline outline             | light tint / light dock     |
| Default Dark (default) | dark  | rounded `7px`             | white + dark shadow         | pink discs                               | light tint / dark tint      |
| Graphite               | dark  | square `3px`, flat        | `#e8eaed` medium, no shadow | blue discs, white hairline               | hairline separators         |
| Midnight               | dark  | circle                    | `#e6e9f2`                   | violet discs, rounded `28%` + outline    | frosted glass               |
| Ocean                  | color | rounded `16px`            | white + shadow              | orange discs                             | dark tint / dark glass dock |
| Forest                 | color | square `4px`, hard shadow | `#f1f5ee` medium            | orange discs                             | solid dark band             |
| Sunset                 | color | circle                    | white + warm shadow         | purple discs, rounded `30%` + white ring | light tint / plum dock      |
| Lavender               | light | rounded `18px`            | `#2a2346` medium            | purple discs, white outline              | frosted white glass         |
| Mint                   | light | circle                    | `#12372a` medium            | green discs, rounded `28%`               | hairline only / green tint  |

Removed near-duplicates (`paper`, `default-grey`, `stone`) resolve to `Default White` for existing configs.

## Context Menu

- **Component:** shadcn `ContextMenu` (`ContextMenuContent`, `ContextMenuGroup`, `ContextMenuItem`, `ContextMenuSeparator`, `ContextMenuShortcut`), opened at the cursor through a virtual anchor; `min-width: 14rem`.
- **Item:** `lucide-react` icon on the left (`size-4`), label, shortcut on the right (`⌘X`, `⌘C`, `⌘V`, `⌫` on macOS; `Ctrl+X`, `Ctrl+C`, `Ctrl+V`, `Del` elsewhere); `Delete…` uses `variant="destructive"` (red text and icon, red-tinted highlight). Groups are separated by `ContextMenuSeparator`.

## Dialogs & Settings Window

- **Dialogs** (add/edit bookmark and folder, delete confirmation, icon picker): shadcn `Dialog` + `DialogHeader`/`DialogTitle` + `Label`/`Input` + `DialogFooter` with `Button` (`outline` cancel, `default` or `destructive` primary), `sm:max-w-md`, blurred `bg-black/10` backdrop (search is the exception: the same `bg-black/10` dim without blur, so the grid stays readable behind it). No accent stripe.
- **Search:** shadcn `Command` (`cmdk`, own ranking via `shouldFilter={false}`) inside a `Dialog`, `72px` from the top, `sm:max-w-xl`; rows show the favicon tile, title, the URL as `host/path` (no `https://`, no trailing slash), and the folder path (the browser's main folder, `Bookmarks Bar`, is left out). Matches are wrapped in `<mark>` (`bg-foreground/12`, semibold, `text-foreground`). With an empty query the panel lists up to 8 recently opened bookmarks (`Recently opened`), or a one-line hint when none are known yet. Secondary text uses `--muted-foreground` (`oklch(0.52 0 0)` light, `oklch(0.708 0 0)` dark): at least `4.5:1` on the highlighted row (`--muted`) in both modes.
- **Settings window:** its own page `settings.html`, opened as a separate `880×680` browser popup window (`chrome.windows.create`, one at a time: opening again focuses it and switches the section), so it never covers the grid or dock; light shadcn surface independent of the New Tab theme; Escape closes it unless a select or menu is open. Two columns:
  - Left: `w-52` navigation of ghost `Button`s with `lucide-react` icons on `bg-muted/40`, active item `bg-background` + `shadow-xs`.
  - Right: section title, groups separated by `Separator`; `Switch` for booleans, `Tabs` as a segmented control for `Small / Medium / Large`, `3×3 / 2×2`, dock background, background source, text color, and language; `Slider` with the value on the right; `Select` for folders and blend mode; `Button` for actions. Labels sit in a `w-44` column.
- **Toolbar popup:** `280px` wide; ghost `Button` rows with icons, `Separator`, and a form of `Label` + `Input` + `Select` + `Button`.
