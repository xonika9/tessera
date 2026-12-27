import { useCustomIcon } from "#app/newtab/favicon/custom-icons";
import {
  type FaviconLayout,
  type FaviconLookupOptions,
  faviconLayout,
  useFaviconVisual,
} from "#app/newtab/favicon/favicon-visual";

/**
 * What to draw for a bookmark: its custom icon, or the favicon visual with its layout for `style`.
 * `layout` is undefined while there is no favicon image to lay out.
 */
export function useBookmarkArtwork(
  id: string,
  url: string,
  style: Parameters<typeof faviconLayout>[1],
  options?: FaviconLookupOptions,
) {
  const custom = useCustomIcon(id);
  const visual = useFaviconVisual(url, custom.status === "absent", options);
  const layout: FaviconLayout | undefined = visual?.faviconUrl
    ? faviconLayout(visual, style)
    : undefined;
  return { custom, visual, layout };
}
