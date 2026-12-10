import { useEffect, type RefObject } from "react";
import { prefersReducedMotion } from "@/lib/motion";

/** iOS and iPadOS already bounce every scroller natively; a second rubber band would double it. */
function nativeBounce(): boolean {
  const ua = navigator.userAgent;
  return /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/**
 * Rubber band past the edge of a horizontal scroller (the book feed, the topic chips).
 * Dragging beyond the first or the last item pulls the row with growing resistance and it springs
 * back on release, instead of stopping dead. Touch only, listeners are passive (scrolling stays
 * native and smooth), the offset is written straight to `style.transform` once per frame and
 * React never re-renders. Off on iOS (native bounce) and with reduced motion.
 */
export function useRubberBand(ref: RefObject<HTMLElement>, deps: unknown[] = []) {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === "undefined" || nativeBounce() || prefersReducedMotion()) return;
    let startX = 0, startY = 0, edgeX: number | null = null, axis: "x" | "y" | null = null, offset = 0, frame = 0;
    const write = () => {
      frame = 0;
      el.style.transform = offset ? `translate3d(${offset.toFixed(1)}px,0,0)` : "";
    };
    const settle = () => {
      if (!offset) return;
      offset = 0;
      el.style.transition = "transform 420ms cubic-bezier(0.34, 1.56, 0.64, 1)";
      el.style.transform = "";
      const clear = () => { el.style.transition = ""; };
      el.addEventListener("transitionend", clear, { once: true });
      window.setTimeout(clear, 480);
    };
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      startX = event.touches[0].clientX; startY = event.touches[0].clientY;
      edgeX = null; axis = null;
      el.style.transition = "";
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - startX, dy = touch.clientY - startY;
      if (!axis) {
        if (Math.abs(dx) + Math.abs(dy) < 8) return;
        axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      }
      if (axis !== "x") return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 1) return; // a row that does not scroll has no edge to stretch past
      const atStart = el.scrollLeft <= 0.5, atEnd = el.scrollLeft >= max - 0.5;
      // The drag past the edge counts from where the edge was reached, not from the touch start.
      const pastStart = atStart && touch.clientX > (edgeX ?? startX);
      const pastEnd = atEnd && touch.clientX < (edgeX ?? startX);
      if (!pastStart && !pastEnd) {
        edgeX = atStart || atEnd ? touch.clientX : null;
        if (offset) { offset = 0; if (!frame) frame = requestAnimationFrame(write); }
        return;
      }
      if (edgeX === null) edgeX = touch.clientX;
      const over = touch.clientX - edgeX;
      const width = el.clientWidth || 1;
      // Resistance grows with distance: about half at first, never more than a fifth of the row.
      offset = (over * 0.5) / (1 + Math.abs(over) / (width * 0.6));
      if (!frame) frame = requestAnimationFrame(write);
    };
    const end = () => {
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      settle();
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: true });
    el.addEventListener("touchend", end, { passive: true });
    el.addEventListener("touchcancel", end, { passive: true });
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      if (frame) cancelAnimationFrame(frame);
      el.style.transform = ""; el.style.transition = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
