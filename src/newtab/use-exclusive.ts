import { useRef, useState } from "react";

/** Runs one async task at a time: calls made while `busy` are ignored. */
export function useExclusive() {
  // The ref blocks a second call made before React re-renders with `busy`.
  const running = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = async (task: () => void | Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return { busy, run };
}
