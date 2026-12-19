import { useLayoutEffect, useState, type ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { LANGUAGES } from "@/lib/types";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { BACKGROUND_GRACE_MS } from "@/lib/parentGate";
import { beginReview, endReview } from "@/lib/reviewSession";
import { ParentGate } from "./ParentGate";
import { useParentAccess } from "./ParentAccess";

const copy = {
  ru: {
    title: "Тестирование Bookser",
    limit: "Только для взрослых 18+. Используйте вымышленный профиль и свои материалы. Не вводите данные детей и не записывайте их голоса.",
    audio: "Сервер Bookser распознаёт голос. Для озвучки текст может передаваться в ElevenLabs.",
    ai: "Для ответов, проверки пересказа и работы с книгой Google Gemini может получать текст разговора, сведения из него, возраст из профиля, ответы, страницы и фотографии книги. Выбранная обложка сохраняется в библиотеке.",
    agree: "Мне есть 18 лет. Разрешаю эту обработку на время проверки.",
    start: "Подтвердить кодом", cancel: "Не разрешать и посмотреть интро",
  },
  kk: {
    title: "Bookser сынақ нұсқасы",
    limit: "Тек 18 жастан асқан ересектерге арналған. Ойдан шығарылған профиль мен өз материалдарыңызды пайдаланыңыз. Балалардың деректерін енгізбеңіз, дауысын жазбаңыз.",
    audio: "Bookser сервері дауысты таниды. Дыбыстау үшін мәтін ElevenLabs қызметіне жіберілуі мүмкін.",
    ai: "Сұрақтарға жауап беру, мазмұндаманы тексеру және кітаппен жұмыс істеу үшін Google Gemini қызметіне әңгіме мәтіні мен ондағы мәліметтер, профильдегі жас, жауаптар, кітап беттері мен фотосуреттері жіберілуі мүмкін. Таңдалған мұқаба кітапханада сақталады.",
    agree: "Менің жасым 18-де немесе одан үлкен. Сынақ кезінде деректерді осылай өңдеуге келісемін.",
    start: "Кодпен растау", cancel: "Рұқсат бермей, кіріспені көру",
  },
  en: {
    title: "Test Bookser",
    limit: "Adults 18+ only. Use a fictional profile and your own materials. Do not enter children’s data or record their voices.",
    audio: "Bookser’s server processes speech. Text may go to ElevenLabs for narration.",
    ai: "To answer questions, check retellings and process books, Google Gemini may receive transcripts, details from conversations, profile age, answers, book text and page photos. The selected cover is saved in the library.",
    agree: "I’m at least 18 and allow this processing for this test session.",
    start: "Confirm with PIN", cancel: "Decline and watch the intro",
  },
};

// Only mounted inside the native internal build, keyed by the signed-in family.
export function InternalSession({ replay, children }: { replay: () => void; children: ReactNode }) {
  const { language, setLanguage } = useGuidePreferences();
  const { lock } = useParentAccess();
  const [stage, setStage] = useState<"notice" | "pin" | "active">("notice");
  const [agreed, agree] = useState(false);
  const c = copy[language];
  useLayoutEffect(() => {
    const session = stage === "active" ? beginReview() : undefined;
    let hidden: number | undefined;
    function stop() {
      if (session) endReview(session);
      lock();
      agree(false);
      setStage("notice");
    }
    function visibility() {
      if (document.hidden) hidden = Date.now();
      else if (hidden !== undefined) {
        const elapsed = Date.now() - hidden;
        hidden = undefined;
        if (elapsed < 0 || elapsed >= BACKGROUND_GRACE_MS) stop();
      }
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", stop);
    window.addEventListener("bookser:end-review", stop);
    return () => {
      if (session) endReview(session);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("bookser:end-review", stop);
    };
  }, [stage, lock]);
  if (stage === "active") return <>{children}</>;
  if (stage === "pin") return <ParentGate purpose="review" onCancel={() => { agree(false); setStage("notice"); }}
    onUnlocked={() => { if (agreed) setStage("active"); }} />;
  return <main className="fixed inset-0 overflow-y-auto bg-[#fff6e6] text-[#3c2519]" lang={language}
    style={{ padding: "calc(1rem + env(safe-area-inset-top)) 1rem calc(1rem + env(safe-area-inset-bottom))" }}>
    <div className="mx-auto max-w-md grid gap-4 leading-snug">
      <div className="language-choices mx-auto">
        {LANGUAGES.map(({ value, label }) => <button key={value} type="button" lang={value}
          aria-pressed={language === value} onClick={() => { agree(false); setLanguage(value); }}>{label}</button>)}
      </div>
      <div className="grid gap-4 p-5 rounded-3xl bg-white border-2 border-[#e6d2b6]">
        <ShieldCheck size={36} color="#39713e" aria-hidden />
        <h1 className="text-2xl font-extrabold">{c.title}</h1>
        <strong>{c.limit}</strong><p>{c.audio}</p><p>{c.ai}</p>
        <label className="flex gap-3 items-start font-bold">
          <input className="w-6 h-6 shrink-0 accent-[#376535]" type="checkbox" checked={agreed}
            onChange={event => agree(event.target.checked)} />{c.agree}
        </label>
        <button className="btn-primary w-full" disabled={!agreed} onClick={() => { if (agreed) setStage("pin"); }}>{c.start}</button>
        <button className="min-h-12 underline font-bold" onClick={replay}>{c.cancel}</button>
      </div>
    </div>
  </main>;
}
