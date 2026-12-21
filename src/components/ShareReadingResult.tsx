import { useRef, useState } from "react";
import { Share2 } from "lucide-react";
import { READER_COPY } from "@/lib/readerCopy";
import type { Language } from "@/lib/types";
import { ParentAction } from "./ParentAction";
import { RoomSheet } from "./RoomControls";
import { useToast } from "./Toast";

const copy = {
  ru: { done: "Ещё одна книга прочитана в Bookser!", copy: "Скопировать", error: "Не получилось поделиться результатом" },
  kk: { done: "Bookser-де тағы бір кітап оқылды!", copy: "Көшіру", error: "Нәтижені бөлісу мүмкін болмады" },
  en: { done: "Another book finished in Bookser!", copy: "Copy", error: "Could not share the result" },
};

// A family-supplied title can contain a child's name too. Only accept the speed and locale.
export function ShareReadingResult({ language, wpm }: { language: Language; wpm: number }) {
  const ui = READER_COPY[language];
  const c = copy[language];
  const toast = useToast();
  const [preview, setPreview] = useState<string | null>(null);
  const used = useRef(false);
  function open() {
    used.current = false;
    setPreview(c.done + (Number.isFinite(wpm) && wpm > 0 ? " " + Math.round(wpm) + " " + ui.pace : ""));
  }
  const cancel = () => { used.current = true; setPreview(null); };
  async function send(approved: () => boolean, text: string) {
    if (used.current || !approved()) return;
    cancel();
    try {
      // A fresh tap in the preview supplies the activation required by iOS.
      if (navigator.share) await navigator.share({ title: "Bookser", text });
      else {
        await navigator.clipboard.writeText(text);
        toast({ icon: "📋", title: ui.copied, description: ui.copiedHint });
      }
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") toast({ icon: "❗", title: c.error });
    }
  }
  return <>
    <button type="button" className="bar-link finish-share" onClick={open}>
      <Share2 size={16} strokeWidth={2.4} aria-hidden="true" />{ui.share}
    </button>
    {preview && <ParentAction purpose="share" onCancel={cancel}>
      {approved => <RoomSheet title={ui.result} onClose={cancel} className="small-sheet">
        <div className="grid gap-4 text-center" lang={language}>
          <h2 className="font-display text-xl font-extrabold">{ui.result}</h2>
          <p>{preview}</p>
          <button type="button" className="btn-primary w-full" onClick={() => void send(approved, preview)}>
            {typeof navigator.share === "function" ? ui.share : c.copy}
          </button>
          <button type="button" className="btn-ghost w-full" onClick={cancel}>{ui.cancel}</button>
        </div>
      </RoomSheet>}
    </ParentAction>}
  </>;
}
