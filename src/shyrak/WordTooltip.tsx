/**
 * The prototype's word tooltip: tapping a word in the reader shows it on a small wooden plank above
 * it for a moment. Display only: one delegated click listener on the page, no reader state, no
 * engine calls (the existing tap still asks Shyraq to say the word).
 */
import { useEffect, useRef, useState } from "react";

export function WordTooltip() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; lang?: string } | null>(null);
  const timer = useRef<number>();
  useEffect(() => {
    const show = (event: MouseEvent) => {
      const word = (event.target as Element | null)?.closest?.(".reading-canvas [data-word-index]");
      if (!(word instanceof HTMLElement)) return;
      if (word.hasAttribute("data-gloss")) { setTip(null); return; }
      const text = (word.textContent ?? "").replace(/[^\p{L}\p{M}\p{N}'’-]+/gu, " ").trim();
      if (!text) return;
      const r = word.getBoundingClientRect();
      setTip({ text, x: r.left + r.width / 2, y: r.top, lang: word.closest("[lang]")?.getAttribute("lang") ?? undefined });
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setTip(null), 1600);
    };
    const hide = () => setTip(null);
    document.addEventListener("click", show, { passive: true });
    window.addEventListener("scroll", hide, { passive: true });
    return () => { document.removeEventListener("click", show); window.removeEventListener("scroll", hide); window.clearTimeout(timer.current); };
  }, []);
  if (!tip) return null;
  return <span className="sh-word-tip" lang={tip.lang} aria-hidden="true"
    style={{ left: Math.max(60, Math.min(window.innerWidth - 60, tip.x)), top: Math.max(8, tip.y - 8) }}>{tip.text}</span>;
}
