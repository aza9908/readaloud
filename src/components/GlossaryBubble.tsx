/**
 * GlossaryBubble — the meaning of a glossary word, next to the word the child tapped.
 * Shyraq can read it aloud (guide voice). Closes on Escape, on a tap elsewhere and on a page turn.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Volume2, X } from "lucide-react";
import { GLOSSARY_COPY, type GlossaryEntry } from "@/lib/glossary";
import type { Language } from "@/lib/types";

export interface GlossaryTarget { index: number; word: string; entry: GlossaryEntry; rect: { top: number; bottom: number; left: number; width: number } }

export function GlossaryBubble({ target, language, guideLanguage, playing, listen, close }: {
  target: GlossaryTarget;
  language: Language;
  guideLanguage: Language;
  playing: boolean;
  listen?: () => void;
  close: () => void;
}) {
  const bubble = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number; above: boolean } | null>(null);
  const copy = GLOSSARY_COPY[guideLanguage];
  const shown = target.word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");

  useLayoutEffect(() => {
    const el = bubble.current;
    if (!el) return;
    const { innerWidth, innerHeight } = window;
    const width = el.offsetWidth, height = el.offsetHeight;
    const centre = target.rect.left + target.rect.width / 2;
    const left = Math.min(innerWidth - width - 12, Math.max(12, centre - width / 2));
    const above = target.rect.bottom + 10 + height > innerHeight - 12 && target.rect.top - 10 - height > 12;
    setPlace({ left, top: above ? target.rect.top - 10 - height : target.rect.bottom + 10, above });
  }, [target]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    const onDown = (event: PointerEvent) => {
      if (bubble.current && !bubble.current.contains(event.target as Node) && !(event.target as Element)?.closest?.("[data-gloss]")) close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("scroll", close, { passive: true });
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown, true); window.removeEventListener("scroll", close); };
  }, [close]);

  const arrow = place ? Math.min(Math.max(target.rect.left + target.rect.width / 2 - place.left, 18), (bubble.current?.offsetWidth ?? 200) - 18) : 0;
  return <div ref={bubble} className="glossary-bubble" role="dialog" aria-label={copy.title} lang={guideLanguage}
    data-above={place?.above ? "true" : undefined}
    style={{ top: place?.top ?? -9999, left: place?.left ?? 0, visibility: place ? "visible" : "hidden", ["--arrow" as string]: arrow + "px" }}>
    <div className="glossary-bubble-head">
      <strong lang={language}>{shown}</strong>
      <button type="button" className="glossary-bubble-close" aria-label={copy.close} title={copy.close} onClick={close}><X size={18} aria-hidden="true" /></button>
    </div>
    <p className="glossary-bubble-meaning" lang={language}>{target.entry.meaning}</p>
    {target.entry.synonyms.length > 0 && <p className="glossary-bubble-similar"><span>{copy.similar}:</span> <bdi lang={language}>{target.entry.synonyms.join(", ")}</bdi></p>}
    {listen && <button type="button" className="glossary-bubble-listen" disabled={playing} onClick={listen}>
      <Volume2 size={18} aria-hidden="true" /><span>{copy.listen}</span>
    </button>}
  </div>;
}
