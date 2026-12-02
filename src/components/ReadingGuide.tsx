import { Pause, Volume2 } from "lucide-react";
import lumi from "@/assets/companions/fox.webp";
import type { Language } from "@/lib/types";
import type { ReadingIssue } from "@/hooks/useSpeechReader";
import lines from "@/lib/guideLines.json";

const copy = {
  ru: { ready: "Начни с выделенного слова.", active: "Читай в своём темпе.", complete: "Ты дошёл до конца страницы.",
    sounds: "Послушать слово", stop: "Остановить озвучку", thinking: "Сейчас покажу, как звучит.", title: "Луми" },
  kk: { ready: "Белгіленген сөзден баста.", active: "Өз қарқыныңмен оқы.", complete: "Беттің соңына жеттің.",
    sounds: "Сөзді тыңдау", stop: "Дыбысты тоқтату", thinking: "Сөздің қалай айтылатынын көрсетемін.", title: "Луми" },
  en: { ready: "Start with the highlighted word.", active: "Read at your own pace.", complete: "You reached the end of the page.",
    sounds: "Hear the word", stop: "Stop audio", thinking: "Here’s how it sounds.", title: "Lumi" },
};

export function ReadingGuide({ language, listening, playing, issue, hint, message, listenWord, stop }: {
  language: Language; listening: boolean; playing: boolean; issue: ReadingIssue | null;
  hint: string | null; message: "idle" | "turn" | "complete" | "praise" | null;
  listenWord?: () => void; stop: () => void;
}) {
  const labels = copy[language];
  const text = issue ? (language === "ru" && hint ? hint : lines[language].retry) :
    message === "complete" ? labels.complete : message ? lines[language][message] :
      listening ? labels.active : labels.ready;
  return (
    <aside className="reader-guide" lang={language} aria-label={labels.title} data-speaking={playing} data-retry={!!issue}>
      <span className="reader-guide-portrait"><img src={lumi} alt="" width="42" height="42" /></span>
      <div className="reader-guide-copy">
        <strong>{labels.title}</strong>
        <p className={issue ? "reader-live-hint" : undefined} role="status">{text}</p>
      </div>
      {(playing || (issue && listenWord)) && <button type="button" className="round-control"
        aria-label={playing ? labels.stop : labels.sounds} title={playing ? labels.stop : labels.sounds}
        onClick={playing ? stop : listenWord}>
        {playing ? <Pause size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
      </button>}
    </aside>
  );
}
