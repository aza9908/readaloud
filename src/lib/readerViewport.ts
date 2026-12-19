type Box = Pick<DOMRect, "top" | "bottom" | "left" | "right">;

/** Only a toolbar/dock covering this column can obscure the reading line. */
export function revealDistance(word: Box, height: number, header?: Box, dock?: Box, offset = 0, following = false) {
  const overlaps = (box: Box) => box.left < word.right && box.right > word.left &&
    box.bottom > offset && box.top < offset + height;
  const top = (header && overlaps(header) ? Math.max(offset, header.bottom) : offset) + 8;
  const bottom = (dock && overlaps(dock) ? Math.min(offset + height, dock.top) : offset + height) - 8;
  const size = word.bottom - word.top;
  if (bottom <= top || size <= 0) return 0;
  // A wrapped word taller than the remaining space must not oscillate.
  if (size >= bottom - top && word.top < bottom && word.bottom > top) return 0;
  const inset = Math.min(size, Math.max(0, (bottom - top - size) / 3));
  if (word.top < top - 2) return word.top - top - inset;
  // Reserve the next line before a reader reaches the dock. Move a few lines
  // together, leaving room above for a retry. Never scroll on a timer.
  if (following && size < bottom - top) {
    const room = bottom - top - size;
    const reserve = Math.min(room * .32, Math.max(size * 1.6, room * .22));
    if (word.bottom > bottom - reserve + 2) return word.top - top - room * .42;
  }
  if (word.bottom > bottom + 2) return word.bottom - bottom + inset;
  return 0;
}

const overlay = (selector: string) => {
  const el = document.querySelector(selector);
  if (!el) return;
  const css = getComputedStyle(el);
  if ((css.position === "sticky" || css.position === "fixed") && css.visibility !== "hidden") {
    return el.getBoundingClientRect();
  }
};

/** The word's own scroll box, when the text column scrolls by itself (the campfire reader in landscape). */
function scrollBox(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const y = getComputedStyle(node).overflowY;
    if ((y === "auto" || y === "scroll") && node.scrollHeight > node.clientHeight + 1) return node;
  }
  return null;
}

// Native scrolling must not fight a finger or a trackpad. Resume only on a
// subsequent highlight, never from an idle timeout or a stale microphone event.
let dragging = false, holdUntil = 0;
const destinations = new WeakMap<HTMLElement | Window, { top: number; time: number }>();
export function respectManualScroll() {
  const pause = () => { holdUntil = performance.now() + 950; };
  const move = () => { dragging = true; };
  const end = () => { if (dragging) pause(); dragging = false; };
  const events = { wheel: pause, touchmove: move, touchend: end, touchcancel: end };
  for (const [type, listener] of Object.entries(events)) {
    window.addEventListener(type, listener, { passive: true, capture: true });
  }
  return () => {
    for (const [type, listener] of Object.entries(events)) window.removeEventListener(type, listener, true);
    dragging = false;
    holdUntil = 0;
    destinations.delete(window);
  };
}

export function revealWord(el: HTMLElement, following = false) {
  if (!el.isConnected || dragging || performance.now() < holdUntil) return;
  const box = scrollBox(el);
  const word = el.getBoundingClientRect();
  const viewport = window.visualViewport;
  const delta = box
    ? revealDistance(word, box.clientHeight, undefined, undefined, box.getBoundingClientRect().top, following)
    : revealDistance(word, viewport?.height ?? window.innerHeight, overlay(".reader-toolbar"),
        overlay(".reader-controls"), viewport?.offsetTop, following);
  if (!delta) return;
  const scroller = box ?? window;
  const from = box ? box.scrollTop : window.scrollY;
  const max = box ? box.scrollHeight - box.clientHeight : document.documentElement.scrollHeight - window.innerHeight;
  const top = Math.max(0, Math.min(max, Math.round(from + delta)));
  if (Math.abs(top - from) < 1) return;
  const previous = destinations.get(scroller);
  const time = performance.now();
  if (previous && Math.abs(previous.top - top) <= 2 && time - previous.time < 450) return;
  destinations.set(scroller, { top, time });
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  scroller.scrollTo({ top, behavior: reduced ? "instant" : "smooth" });
}
