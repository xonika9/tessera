import { BookmarkPlus } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { Button } from "#app/components/ui/button";
import { Tile } from "#app/newtab/components/Tile";
import { useRovingFocus } from "#app/newtab/components/use-roving-focus";
import { useT } from "#app/newtab/i18n";
import { focusDestinationAfterNavigation } from "#app/newtab/keyboard";
import { useBookmarksStore } from "#app/newtab/state/bookmarks-store";
import { useConfigStore } from "#app/newtab/state/config-store";
import { hasOverlay, useUiStore } from "#app/newtab/state/ui-store";
import type { BookmarkNode } from "#app/platform/types";
import { gridMaxWidth, tileMetrics } from "#app/shared/layout";

/** Moves focus into the new folder's tiles (or its empty state) after navigation. */
function useFocusAfterNavigation(
  path: string[],
  ids: string[],
  focusTile: (id: string) => boolean,
  focusContainer: () => boolean,
) {
  const focusFirstTileFor = useBookmarksStore((s) => s.focusFirstTileFor);
  const clearFocusFirstTileRequest = useBookmarksStore((s) => s.clearFocusFirstTileRequest);
  const previousPath = useRef<string[] | null>(null);
  useEffect(() => {
    const previous = previousPath.current;
    previousPath.current = path;
    if (!previous) return;
    const explicit = focusFirstTileFor !== null && focusFirstTileFor === path[path.length - 1];
    if (focusFirstTileFor !== null) clearFocusFirstTileRequest();
    const target = focusDestinationAfterNavigation(previous, path, ids, explicit);
    if (target?.kind === "tile") focusTile(target.id);
    else if (target?.kind === "empty") focusContainer();
  }, [path, ids, focusFirstTileFor, clearFocusFirstTileRequest, focusTile, focusContainer]);
}

/** Moves focus to the newly shown grid when its first bookmark ends an empty-folder state. */
function useFocusAfterFirstItem(ids: string[], focusTile: (id: string) => boolean) {
  const dialogOpen = useUiStore((s) => s.dialog !== null);
  const hadItems = useRef(ids.length > 0);
  const waiting = useRef(false);
  useEffect(() => {
    const had = hadItems.current;
    hadItems.current = ids.length > 0;
    if (!had && ids.length > 0) waiting.current = true;
    if (!waiting.current || ids.length === 0) return;
    if (dialogOpen || hasOverlay()) return;
    waiting.current = false;
    if (document.activeElement !== document.body || !document.hasFocus()) return;
    const first = ids[0];
    if (first !== undefined) focusTile(first);
  }, [ids, dialogOpen, focusTile]);
}

export function BookmarkGrid({ items }: { items: BookmarkNode[] }) {
  const layout = useConfigStore((s) => s.config.layout);
  const size = useConfigStore((s) => s.config.icons.size);
  const path = useBookmarksStore((s) => s.path);
  const tile = tileMetrics(size);
  const t = useT();
  const openDialog = useUiStore((s) => s.openDialog);
  const ids = useMemo(() => items.map((node) => node.id), [items]);
  const roving = useRovingFocus(ids);
  useFocusAfterNavigation(path, ids, roving.focusTile, roving.focusContainer);
  useFocusAfterFirstItem(ids, roving.focusTile);

  if (items.length === 0) {
    const folderId = path[path.length - 1];
    return (
      <div
        ref={roving.containerRef}
        className="grid-empty"
        data-testid="empty-folder"
        tabIndex={-1}
      >
        <p className="grid-empty-title">{t("app.emptyFolder")}</p>
        <p className="grid-empty-hint">{t("app.emptyFolderHint")}</p>
        {folderId !== undefined && (
          <Button
            type="button"
            variant="secondary"
            data-testid="empty-folder-add"
            onClick={() => openDialog({ kind: "bookmark", mode: "add", parentId: folderId })}
          >
            <BookmarkPlus aria-hidden />
            {t("menu.addBookmark")}
          </Button>
        )}
      </div>
    );
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrow/Space/Menu keys act on the focused tile inside.
    <div
      ref={roving.containerRef}
      className="bookmark-grid"
      data-testid="bookmark-grid"
      onFocus={roving.onFocus}
      onKeyDown={roving.onKeyDown}
      onKeyUp={roving.onKeyUp}
      style={{
        gridTemplateColumns: `repeat(auto-fill, ${tile.width}px)`,
        gridAutoRows: `${tile.height}px`,
        columnGap: layout.columnGap,
        rowGap: layout.rowGap,
        maxWidth: gridMaxWidth(layout, tile.width),
        ["--column-gap" as string]: `${layout.columnGap}px`,
      }}
    >
      {items.map((node) => (
        <Tile
          key={node.id}
          node={node}
          iconSize={tile.icon}
          tabIndex={node.id === roving.tabStopId ? 0 : -1}
        />
      ))}
    </div>
  );
}
