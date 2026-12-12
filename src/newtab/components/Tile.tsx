import { BookmarkTile } from "#app/newtab/components/BookmarkTile";
import { FolderTile } from "#app/newtab/components/FolderTile";
import type { BookmarkNode } from "#app/platform/types";
import { isBookmark } from "#app/shared/tree";

interface TileProps {
  node: BookmarkNode;
  iconSize: number;
  variant?: "grid" | "dock";
}

export function Tile({ node, iconSize, variant }: TileProps) {
  if (!isBookmark(node)) return <FolderTile node={node} variant={variant} />;
  return <BookmarkTile node={node} iconSize={iconSize} variant={variant} />;
}
