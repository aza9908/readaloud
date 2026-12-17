import { SHELL } from "./shell";

/** Follow the device appearance until the reader chooses a theme. */
export const appearance = window.matchMedia("(prefers-color-scheme: dark)");
export function applyAppearance() {
  let saved: string | null = null;
  try { saved = localStorage.getItem("theme"); } catch { /* Private browsing may disable storage. */ }
  // The campfire shell has a night (dark) and a day (light) look; both follow the device until the reader picks one.
  document.documentElement.classList.toggle("dark", saved === "dark" || (saved !== "light" && appearance.matches));
}

/**
 * In the campfire shell every screen wears the campfire look: the child's screens, the parent area and the
 * landing (owner, 2026-12-17: the whole app in one style). `data-child` scopes those styles; the classic shell never gets it.
 */
export function markCampfire() {
  if (SHELL === "shyrak") document.documentElement.dataset.child = "";
}
