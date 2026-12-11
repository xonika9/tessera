import { BookmarkTile } from "#app/newtab/components/BookmarkTile";
import { FolderTile } from "#app/newtab/components/FolderTile";
import type { BookmarkNode } from "#app/platform/types";

interface TileProps {
  node: BookmarkNode;
  iconSize: number;
  variant?: "grid" | "dock";
}

export function Tile({ node, iconSize, variant }: TileProps) {
  if (node.url === undefined) return <FolderTile node={node} variant={variant} />;
  return <BookmarkTile node={{ ...node, url: node.url }} iconSize={iconSize} variant={variant} />;
}
