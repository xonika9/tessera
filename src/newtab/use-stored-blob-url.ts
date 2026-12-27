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
  /** The effect instance that owns the current lookup; cleared when its URL is revoked. */
  const active = useRef<{ key: string; url: string | null } | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (key === null) {
      active.current = null;
      return;
    }
    let alive = true;
    let objectUrl: string | null = null;
    const owner = { key, url: null as string | null };
    active.current = owner;
    loadRef.current().then(
      (blob) => {
        if (!alive) return;
        if (blob instanceof Blob) {
          objectUrl = URL.createObjectURL(blob);
          owner.url = objectUrl;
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
      if (active.current === owner) active.current = null;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [key]);

  if (key === null) return { status: "absent" };
  if (loaded?.key !== key || active.current?.key !== key) return { status: "pending" };
  if (loaded.state.status === "present" && active.current.url !== loaded.state.url) {
    return { status: "pending" };
  }
  return loaded.state;
}
