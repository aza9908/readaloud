import { useEffect, useState, type ReactNode } from "react";
import { BookOpen, X } from "lucide-react";
import type { ReaderCopy } from "@/lib/readerCopy";

/** The tools are within thumb reach. Offer a way back when the text has scrolled away. */
export function FloatingGo({ ui, cancel, children }: { ui: ReaderCopy; cancel?: () => void; children: ReactNode }) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const text = document.querySelector("#reader-passage .reading-canvas");
    if (!text || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      setAway(!entry.isIntersecting && entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0));
    }, { rootMargin: "-100px 0px 0px" });
    observer.observe(text);
    return () => observer.disconnect();
  }, []);

  function jump() {
    const destination = document.getElementById("reader-passage");
    if (!destination) return;
    destination.focus({ preventScroll: true });
    const word = destination.querySelector(".word-current");
    (word ?? destination).scrollIntoView({ block: word ? "center" : "start" });
  }

  return (
    <div className="reader-paused reader-command">
      {children}
      {cancel ? <button type="button" className="reader-bookmark reader-jump reader-cancel" onClick={cancel}>
        <X size={22} aria-hidden="true" />{ui.cancel}
      </button> : away && <button className="reader-bookmark reader-jump" type="button" onClick={jump} aria-controls="reader-passage">
        <BookOpen size={22} aria-hidden="true" />{ui.toText}
      </button>}
    </div>
  );
}
