import { memo } from "react";
import { BookmarkTile } from "#app/newtab/components/BookmarkTile";
import { FolderTile } from "#app/newtab/components/FolderTile";
import type { TileVariant } from "#app/newtab/components/tile-interaction";
import type { BookmarkNode } from "#app/platform/types";
import { isBookmark } from "#app/shared/tree";

interface TileProps {
  node: BookmarkNode;
  iconSize: number;
  variant?: TileVariant;
  /** Roving tabindex: `0` for the group's one Tab stop, `-1` for the rest. */
  tabIndex: number;
}

export const Tile = memo(function Tile({ node, iconSize, variant, tabIndex }: TileProps) {
  if (!isBookmark(node)) return <FolderTile node={node} variant={variant} tabIndex={tabIndex} />;
  return <BookmarkTile node={node} iconSize={iconSize} variant={variant} tabIndex={tabIndex} />;
});
