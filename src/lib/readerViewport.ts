type Box = Pick<DOMRect, "top" | "bottom" | "left" | "right">;

/** Only a toolbar/dock covering this column can obscure the reading line. */
export function revealDistance(word: Box, height: number, header?: Box, dock?: Box, offset = 0) {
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

let target = -1, lastTime = -Infinity;
export function revealWord(el: HTMLElement) {
  if (!el.isConnected) return;
  const box = scrollBox(el);
  if (box) {
    // The column ends above the dock and below the HUD by itself, so only its own edges count.
    const r = box.getBoundingClientRect();
    const delta = revealDistance(el.getBoundingClientRect(), box.clientHeight, undefined, undefined, r.top);
    if (delta) box.scrollTo({ top: Math.max(0, Math.round(box.scrollTop + delta)), behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    return;
  }
  const viewport = window.visualViewport;
  const delta = revealDistance(el.getBoundingClientRect(), viewport?.height ?? window.innerHeight,
    overlay(".reader-toolbar"), overlay(".reader-controls"), viewport?.offsetTop);
  if (!delta) return;
  const top = Math.max(0, Math.round(window.scrollY + delta));
  if (Math.abs(target - top) <= 2 && performance.now() - lastTime < 450) return;
  target = top;
  lastTime = performance.now();
  window.scrollTo({ top, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}
