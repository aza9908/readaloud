import { useEffect, useState, type ReactNode } from "react";
import { BookOpen, LayoutGrid, X } from "lucide-react";
import type { ReaderCopy } from "@/lib/readerCopy";

/**
 * One actual microphone button for touch, keyboard and screen readers. A sticky bar keeps
 * it in reach on long pages. Its neighbour jumps between the exercises and the current word.
 * The observer only sees the tools row, never a stream of speech or scroll events.
 */
export function FloatingGo({ ui, cancel, children }: { ui: ReaderCopy; cancel?: () => void; children: ReactNode }) {
  const [atTools, setAtTools] = useState(false);
  const starting = !!cancel;
  useEffect(() => {
    if (starting) return;
    const tools = document.getElementById("reader-tools");
    if (!tools || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      setAtTools(entry.isIntersecting && entry.intersectionRatio >= 0.8);
    }, { threshold: 0.8, rootMargin: "0px 0px -92px" });
    observer.observe(tools);
    return () => observer.disconnect();
  }, [starting]);

  function jump() {
    const destination = document.getElementById(atTools ? "reader-passage" : "reader-tools");
    if (!destination) return;
    destination.focus({ preventScroll: true });
    if (atTools) {
      const word = destination.querySelector(".word-current");
      (word ?? destination).scrollIntoView({ block: word ? "center" : "start" });
    } else {
      destination.scrollIntoView({ block: "end" });
    }
  }

  return (
    <div className="reader-paused reader-command">
      {children}
      {cancel ? <button type="button" className="reader-bookmark reader-jump reader-cancel" onClick={cancel}>
        <X size={22} aria-hidden="true" />{ui.cancel}
      </button> : <button className="reader-bookmark reader-jump" type="button" onClick={jump}
        aria-controls={atTools ? "reader-passage" : "reader-tools"}>
        {atTools ? <BookOpen size={22} aria-hidden="true" /> : <LayoutGrid size={22} aria-hidden="true" />}
        {atTools ? ui.toText : ui.menu}
      </button>}
    </div>
  );
}
