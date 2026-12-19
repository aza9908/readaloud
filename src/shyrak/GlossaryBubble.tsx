/**
 * GlossaryBubble — the meaning of a glossary word, next to the word the child tapped.
 * Shyraq can read it aloud (guide voice). Closes on Escape, on a tap elsewhere and on a page turn.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RefreshCw, Volume2, X } from "lucide-react";
import { GLOSSARY_COPY, type GlossaryEntry } from "@/lib/glossary";
import type { Language } from "@/lib/types";

export interface GlossaryTarget {
  index: number;
  word: string;
  entry?: GlossaryEntry;
  error?: "failed" | "limited";
  anchor: HTMLElement;
}

export function GlossaryBubble({ target, language, playing, listen, close, retry }: {
  target: GlossaryTarget;
  language: Language;
  playing: boolean;
  listen?: (entry: GlossaryEntry) => void;
  retry: () => void;
  close: () => void;
}) {
  const bubble = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const meaningId = useId();
  const [place, setPlace] = useState<{ top: number; left: number; above: boolean; arrow: number } | null>(null);
  const copy = GLOSSARY_COPY[language];
  const { entry, error, anchor } = target;
  const dismiss = useCallback(() => {
    close();
    anchor.focus({ preventScroll: true });
  }, [anchor, close]);

  useLayoutEffect(() => {
    const el = bubble.current;
    if (!el) return;
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const width = el.offsetWidth, height = el.offsetHeight;
      const centre = rect.left + rect.width / 2;
      const left = Math.min(window.innerWidth - width - 12, Math.max(12, centre - width / 2));
      const above = rect.bottom + 10 + height > window.innerHeight - 12 && rect.top > window.innerHeight - rect.bottom;
      const top = above ? rect.top - 10 - height : rect.bottom + 10;
      setPlace({ left, top: Math.max(12, Math.min(top, window.innerHeight - height - 12)), above,
        arrow: Math.min(Math.max(centre - left, 18), width - 18) });
    };
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [target, anchor]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
      // The portal is at the end of the document. Tab from the word goes
      // directly to its close/listen controls, past the rest of the reader.
      if (event.key !== "Tab") return;
      if (event.target === anchor && !event.shiftKey) {
        event.preventDefault();
        closeButton.current?.focus({ preventScroll: true });
      } else if (event.target === closeButton.current && event.shiftKey) {
        event.preventDefault();
        anchor.focus({ preventScroll: true });
      }
    };
    const onDown = (event: PointerEvent) => {
      if (bubble.current && !bubble.current.contains(event.target as Node) && !(event.target as Element)?.closest?.("[data-gloss]")) close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown, true);
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && event.target.contains(anchor)) close();
    };
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown, true); window.removeEventListener("scroll", onScroll, true); };
  }, [close, dismiss, anchor]);

  // The campfire reader scrolls inside a clipped panel on iPhone.
  return createPortal(<div ref={bubble} className="glossary-bubble" role="dialog" aria-label={copy.title + " — " + target.word} aria-describedby={meaningId} lang={language}
    data-above={place?.above ? "true" : undefined}
    style={{ top: place?.top ?? -9999, left: place?.left ?? 0, visibility: place ? "visible" : "hidden", ["--arrow" as string]: (place?.arrow ?? 0) + "px" }}>
    <div className="glossary-bubble-head">
      <strong style={{ overflowWrap: "anywhere" }}>{target.word}</strong>
      <button ref={closeButton} type="button" className="glossary-bubble-close" style={{ minWidth: 44, minHeight: 44 }} aria-label={copy.close} title={copy.close} onClick={dismiss}><X size={18} aria-hidden="true" /></button>
    </div>
    <div style={{ maxHeight: "max(5rem, calc(100vh - 172px))", overflowY: "auto", overflowWrap: "anywhere" }}>
      <p className="glossary-bubble-meaning" id={meaningId} role="status">{entry?.meaning ?? copy[error ?? "loading"]}</p>
      {entry && entry.synonyms.length > 0 && <p className="glossary-bubble-similar"><span>{copy.similar}:</span> <bdi>{entry.synonyms.join(", ")}</bdi></p>}
    </div>
    {error === "failed" && <button type="button" className="glossary-bubble-listen" onClick={retry}>
      <RefreshCw size={18} aria-hidden="true" />{copy.retry}
    </button>}
    {entry && listen && <button type="button" className="glossary-bubble-listen" disabled={playing} onClick={() => listen(entry)}>
      <Volume2 size={18} aria-hidden="true" /><span>{copy.listen}</span>
    </button>}
  </div>, document.body);
}
