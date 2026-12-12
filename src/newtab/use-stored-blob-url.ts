import { useEffect, useRef, useState } from "react";

/**
 * Object URL for a Blob kept in IndexedDB (custom icons, the uploaded wallpaper),
 * revoked when it is replaced or the component unmounts. `key` names what to load:
 * it changes whenever the stored Blob may have changed; `null` shows nothing.
 */
export function useStoredBlobUrl(
  load: () => Promise<Blob | undefined>,
  key: string | null,
): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (key === null) {
      setUrl(null);
      return;
    }
    let alive = true;
    let objectUrl: string | null = null;
    loadRef
      .current()
      .then((blob) => {
        if (!alive) return;
        objectUrl = blob instanceof Blob ? URL.createObjectURL(blob) : null;
        setUrl(objectUrl);
      })
      .catch(() => {
        if (alive) setUrl(null);
      });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [key]);

  return url;
}
