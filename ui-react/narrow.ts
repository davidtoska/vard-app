// Whether the window is narrow, for what is another thing there and not only another look.
import { useSyncExternalStore } from "react";

/** The same width as the look has for a narrow screen. */
const NARROW = "(max-width: 640px)";

/** It is followed while the window is made wider or narrower. */
export function useNarrow(): boolean {
  const query = () =>
    typeof window.matchMedia === "function" ? window.matchMedia(NARROW) : undefined;
  return useSyncExternalStore(
    (listener) => {
      const asked = query();
      asked?.addEventListener("change", listener);
      return () => asked?.removeEventListener("change", listener);
    },
    () => query()?.matches ?? false,
    () => false,
  );
}
