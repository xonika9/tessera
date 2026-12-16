import { useEffect, useRef, useState } from "react";

/** `pending` until the lookup settles, then `present` with its object URL or `absent`. */
export type StoredBlobState =
  | { status: "pending" }
  | { status: "absent" }
  | { status: "present"; url: string };

/**
 * Object URL for a Blob kept in IndexedDB (custom icons, the uploaded wallpaper),
 * revoked when it is replaced or the component unmounts. `key` names what to load:
 * it changes whenever the stored Blob may have changed; `null` shows nothing.
 */
export function useStoredBlobUrl(
  load: () => Promise<Blob | undefined>,
  key: string | null,
): StoredBlobState {
  const [loaded, setLoaded] = useState<{ key: string; state: StoredBlobState } | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (key === null) return;
    let alive = true;
    let objectUrl: string | null = null;
    loadRef.current().then(
      (blob) => {
        if (!alive) return;
        if (blob instanceof Blob) {
          objectUrl = URL.createObjectURL(blob);
          setLoaded({ key, state: { status: "present", url: objectUrl } });
        } else {
          setLoaded({ key, state: { status: "absent" } });
        }
      },
      () => {
        if (alive) setLoaded({ key, state: { status: "absent" } });
      },
    );
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [key]);

  if (key === null) return { status: "absent" };
  return loaded?.key === key ? loaded.state : { status: "pending" };
}
