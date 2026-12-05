import { useSyncExternalStore } from "react";

/** Desktop breakpoint for the library: a grid of cards instead of a swipeable feed. */
export const WIDE_SCREEN_QUERY = "(min-width: 64rem)";

const query = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(WIDE_SCREEN_QUERY) : null);

function subscribe(onChange: () => void) {
  const media = query();
  if (!media) return () => {};
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

const snapshot = () => query()?.matches ?? false;

/** True on a desktop-width window; updates when the window is resized across the breakpoint. */
export function useIsWideScreen(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
