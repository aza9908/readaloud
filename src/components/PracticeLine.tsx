import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Fit the actual glyphs, stress marks and syllable gaps. Leave the surrounding
 * button at its full touch size. The sheet scales as it opens, so use unscaled
 * layout widths rather than measuring the animated bounding rectangle. */
export function PracticeLine({ word, children }: { word: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const line = ref.current;
    const box = line?.parentElement;
    if (!line || !box) return;
    const fit = () => {
      const available = box.clientWidth - 2;
      if (available <= 0) return;
      line.style.removeProperty("font-size");
      const natural = line.offsetWidth;
      if (natural <= available) return;
      const size = parseFloat(getComputedStyle(line).fontSize);
      // A very long word in a family's own book can still be scrolled.
      line.style.fontSize = Math.max(14, Math.floor(size * available / natural * 10) / 10) + "px";
    };
    box.scrollLeft = 0;
    fit();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(box);
    window.addEventListener("resize", fit);
    document.fonts?.addEventListener("loadingdone", fit);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", fit);
      document.fonts?.removeEventListener("loadingdone", fit);
    };
  }, [word]);
  return <span className="practice-line" ref={ref}>{children}</span>;
}
