import { SHELL } from "./shell";

/** Follow the device appearance until the reader chooses a theme. */
export const appearance = window.matchMedia("(prefers-color-scheme: dark)");
export function applyAppearance() {
  let saved: string | null = null;
  try { saved = localStorage.getItem("theme"); } catch { /* Private browsing may disable storage. */ }
  // The campfire shell has a night (dark) and a day (light) look; both follow the device until the reader picks one.
  document.documentElement.classList.toggle("dark", saved === "dark" || (saved !== "light" && appearance.matches));
}

/** Child-facing routes of the app: these get the campfire look in the default shell. */
export const isChildPath = (path: string) => /^\/(home|library|heroes|progress|arena|read\/|profiles)/.test(path);

/** Mark the document as a child screen (or not) and re-apply the theme. */
export function markChildArea(path: string) {
  const root = document.documentElement;
  const child = SHELL === "shyrak" && isChildPath(path);
  if (child === (root.dataset.child !== undefined)) return;
  if (child) root.dataset.child = ""; else delete root.dataset.child;
  applyAppearance();
}
