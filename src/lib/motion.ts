/**
 * Small motion helpers shared by the child screens. All of them work on the DOM directly, so a
 * confirmation pulse or a shared-element transition never costs a React render, and every one of
 * them does nothing at all when the device asks for less motion.
 *
 * - `pulse(el)`: a short confirming pulse on the element that just succeeded (CSS `.motion-pulse`).
 * - `expandInto(source, go)`: the tapped card grows into the screen it opens (View Transitions API).
 *   Where the API is missing (older WebKit, the iOS app on older iOS) it simply navigates.
 * - `installTapOrigin()` / `sheetOrigin(el)`: centred sheets grow out of the point that was tapped.
 */

export function prefersReducedMotion(): boolean {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

/** A short pulse that confirms an action. Restarts if it is already running; pure class toggling. */
export function pulse(el: Element | null | undefined, className = "motion-pulse"): void {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove(className);
  void (el as HTMLElement).offsetWidth; // restart the animation
  el.classList.add(className);
  const done = () => el.classList.remove(className);
  el.addEventListener("animationend", done, { once: true });
  // A hidden tab never fires animationend; do not leave the class behind.
  window.setTimeout(done, 900);
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => Promise<void> | void) => { finished: Promise<void> };
};

/** The names used by the shared-element transitions; styled in motion.css. */
export const EXPAND_NAME = "bookser-expand";

/**
 * Resolves with the best element for the selectors (earlier = better), or null after `ms`.
 * Once a lower-priority element is there, a better one gets a short grace period: the reader often
 * renders its page a moment before the resume card or the warm-up sheet opens over it.
 */
function appeared(selectors: string[], ms: number, grace = 90): Promise<HTMLElement | null> {
  return new Promise(resolve => {
    const started = Date.now();
    let firstSeen = 0;
    const look = () => {
      const now = Date.now();
      for (let i = 0; i < selectors.length; i++) {
        const found = document.querySelector<HTMLElement>(selectors[i]);
        if (!found) continue;
        if (i === 0 || (firstSeen && now - firstSeen >= grace) || now - started >= ms) return resolve(found);
        if (!firstSeen) firstSeen = now;
        break;
      }
      if (now - started >= ms) return resolve(null);
      window.setTimeout(look, 16);
    };
    look();
  });
}

/**
 * Where a book opens: the resume card's cover if the reader asks to continue, a sheet that opens
 * over the book (the warm-up), else the page itself.
 */
export const READER_TARGETS = [".resume-cover", ".room-sheet", ".reader-page .reading-canvas"];

/**
 * Open a screen so the tapped element expands into its counterpart on the next screen.
 * `go` must change the route; the new screen is waited for at most `wait` ms (the frame is held
 * while waiting, so this stays short), after which the transition runs with whatever is there.
 */
export function expandInto(source: HTMLElement | null | undefined, go: () => void, targets = READER_TARGETS, wait = 320): void {
  const doc = document as ViewTransitionDocument;
  if (!source || typeof doc.startViewTransition !== "function" || prefersReducedMotion()) { go(); return; }
  let target: HTMLElement | null = null;
  const clear = () => {
    source.style.removeProperty("view-transition-name");
    target?.style.removeProperty("view-transition-name");
  };
  source.style.setProperty("view-transition-name", EXPAND_NAME);
  try {
    const transition = doc.startViewTransition(async () => {
      source.style.removeProperty("view-transition-name");
      go();
      target = await appeared(targets, wait);
      target?.style.setProperty("view-transition-name", EXPAND_NAME);
    });
    transition.finished.then(clear, clear);
  } catch {
    clear();
    go();
  }
}

let lastTap: { x: number; y: number; at: number } | null = null;

/** Remember where the last tap landed, so a sheet can grow from there. Installed once at start. */
export function installTapOrigin(): void {
  window.addEventListener("pointerdown", event => { lastTap = { x: event.clientX, y: event.clientY, at: Date.now() }; }, { capture: true, passive: true });
}

/**
 * Ref callback for centred sheets: sets `--sheet-origin` to the last tap (relative to the sheet),
 * so the opening scale grows out of the button that opened it. Bottom sheets ignore it in CSS.
 */
export function sheetOrigin(el: HTMLElement | null): void {
  if (!el || !lastTap || Date.now() - lastTap.at > 1200) return;
  const left = (window.innerWidth - el.offsetWidth) / 2;
  const top = (window.innerHeight - el.offsetHeight) / 2;
  el.style.setProperty("--sheet-origin", `${Math.round(lastTap.x - left)}px ${Math.round(lastTap.y - top)}px`);
}

/** Ref callback for pictures: a picture still loading is revealed with a mask once it arrives. */
export function revealOnLoad(img: HTMLImageElement | null): void {
  if (!img || img.complete || prefersReducedMotion()) return;
  img.dataset.reveal = "wait";
  const show = () => { img.dataset.reveal = "in"; };
  const drop = () => { delete img.dataset.reveal; };
  img.addEventListener("load", show, { once: true });
  img.addEventListener("error", drop, { once: true });
}
