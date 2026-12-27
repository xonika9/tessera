import type { CSSProperties } from "react";
import { type TileVariant, useTileInteraction } from "#app/newtab/components/tile-interaction";
import { useBookmarkArtwork } from "#app/newtab/favicon/use-bookmark-artwork";
import { openBookmark } from "#app/newtab/open-bookmark";
import { useConfigStore } from "#app/newtab/state/config-store";
import { recordOpened } from "#app/newtab/state/recents";
import type { BookmarkNode } from "#app/platform/types";
import { LIGHT_TILE_COLOR } from "#app/shared/color";
import { getDomainStem, isBookmarklet } from "#app/shared/url";

interface BookmarkTileProps {
  node: BookmarkNode & { url: string };
  iconSize: number;
  variant?: TileVariant;
  tabIndex: number;
}

/** Font size that fits the domain stem on one line inside the tile. */
function stemFontSize(stem: string, iconSize: number): number {
  const fit = (iconSize * 0.82) / (Math.max(stem.length, 1) * 0.56);
  return Math.round(Math.max(iconSize * 0.14, Math.min(iconSize * 0.24, fit)));
}

export function BookmarkIcon({
  node,
  iconSize,
}: {
  node: BookmarkNode & { url: string };
  iconSize: number;
}) {
  const tileStyle = useConfigStore((s) => s.config.icons.tileStyle);
  const { custom, visual, layout } = useBookmarkArtwork(node.id, node.url, tileStyle);
  const stem = getDomainStem(node.url);

  if (custom.status === "present") {
    return (
      <span className="tile-icon tile-icon--custom" data-state="ready" aria-hidden>
        <img className="custom-icon-img" src={custom.url} alt="" draggable={false} />
      </span>
    );
  }
  const style: CSSProperties = {
    backgroundColor:
      layout === "plain" ? LIGHT_TILE_COLOR : (visual?.color ?? "var(--tile-placeholder)"),
  };
  return (
    <span
      className="tile-icon"
      style={style}
      data-state={visual && !visual.provisional ? "ready" : "loading"}
      data-tone={visual?.faviconUrl ? visual.tone : undefined}
      data-layout={layout}
      aria-hidden
    >
      {visual?.faviconUrl ? (
        <img
          className={`tile-favicon tile-favicon--${layout}`}
          src={visual.faviconUrl}
          alt=""
          draggable={false}
        />
      ) : visual ? (
        <span className="tile-stem" style={{ fontSize: stemFontSize(stem, iconSize) }}>
          {stem}
        </span>
      ) : null}
    </span>
  );
}

export function BookmarkTile({ node, iconSize, variant = "grid", tabIndex }: BookmarkTileProps) {
  const interaction = useTileInteraction(
    node,
    () => node.url,
    () => recordOpened(node.id),
  );
  const label = node.title.trim() || getDomainStem(node.url);
  const bookmarklet = isBookmarklet(node.url);
  const href = bookmarklet ? undefined : node.url;

  return (
    <a
      className={`tile tile--${variant} ${interaction.className}`}
      href={href}
      role={bookmarklet ? "link" : undefined}
      draggable={false}
      tabIndex={tabIndex}
      title={node.title ? `${node.title}\n${node.url}` : node.url}
      data-selected={interaction.selected || undefined}
      data-testid="bookmark-tile"
      data-kind="bookmark"
      data-node-id={node.id}
      onPointerDown={interaction.onPointerDown}
      onClick={(event) => {
        if (interaction.handleClick(event)) return;
        recordOpened(node.id);
        openBookmark(node.url, event);
      }}
      onAuxClick={interaction.onAuxClick}
      onMouseDown={interaction.onMouseDown}
    >
      <BookmarkIcon node={node} iconSize={iconSize} />
      <span className="tile-label">{label}</span>
    </a>
  );
}
