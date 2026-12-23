import { useLayoutEffect, useState, type ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { CLASS_ENTRY } from "@/lib/classEntry";
import { LANGUAGES } from "@/lib/types";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { BACKGROUND_GRACE_MS } from "@/lib/parentGate";
import { beginReview, endReview } from "@/lib/reviewSession";
import { ParentGate } from "./ParentGate";
import { useParentAccess } from "./ParentAccess";

const copy = {
  ru: {
    title: "Родителям перед чтением",
    limit: "Bookser сохранит профиль, имя, прогресс и монеты. Для рейтинга лучше выбрать псевдоним.",
    audio: "При чтении вслух и разговоре сервер Bookser распознаёт голос. Для озвучивания текст может передаваться в ElevenLabs. Не называйте в разговоре адрес или телефон.",
    ai: "Приложение проверяет пересказ и ответы на устройстве. OpenAI может получить готовую тему или отрывок из встроенной библиотеки для подготовки подсказок. Снимки страниц распознаются на устройстве.",
    classroom: "Для входа в класс нужно разрешение учителя. Во время соревнований учитель и участники класса видят номер места, скорость чтения и число верных ответов.",
    agree: "Я родитель или законный представитель. Разрешаю такую обработку на время этого сеанса.",
    start: "Подтвердить родительским кодом", cancel: "Пока только посмотреть вступление",
  },
  kk: {
    title: "Оқуды бастамас бұрын ата-анаға",
    limit: "Bookser профильді, есімді, оқу нәтижесін және тиындарды сақтайды. Рейтинг үшін бүркеншік ат таңдаған дұрыс.",
    audio: "Дауыстап оқығанда және сөйлескенде Bookser сервері дауысты таниды. Дыбыстау үшін мәтін ElevenLabs қызметіне жіберілуі мүмкін. Мекенжайыңыз бен телефон нөміріңізді айтпаңыз.",
    ai: "Қолданба мазмұндама мен жауаптарды осы құрылғыда тексереді. Көмекші материалдар әзірлеу үшін OpenAI қызметіне дайын тақырып немесе қолданба кітапханасынан үзінді жіберілуі мүмкін. Суреттегі мәтін құрылғыда танылады.",
    classroom: "Сыныпқа қосылу үшін мұғалімнің рұқсаты қажет. Жарыс кезінде мұғалім мен сынып оқушылары орын нөмірін, оқу жылдамдығын және дұрыс жауаптар санын көреді.",
    agree: "Мен баланың ата-анасымын немесе заңды өкілімін. Осы сеанс кезінде деректерді осылай өңдеуге келісемін.",
    start: "Ата-ана кодымен растау", cancel: "Тек кіріспені көру",
  },
  en: {
    title: "Before you read together",
    limit: "Bookser saves the profile, name, reading progress and coins. Choose a nickname for the leaderboard.",
    audio: "Bookser’s server processes speech for reading aloud and conversations. Text may go to ElevenLabs for narration. Please leave addresses and phone numbers out of the conversation.",
    ai: "This device checks retellings and answers. OpenAI may receive preset topics or text from the built-in library to prepare hints. Page photos are read on this device.",
    classroom: "Joining a class requires teacher approval. During a challenge, the teacher and classmates see the seat number, reading speed and number of correct answers.",
    agree: "I’m a parent or legal guardian and allow this processing for this session.",
    start: "Confirm with parent PIN", cancel: "Watch the intro only",
  },
};

// A parent must approve this session again after a family change or expiry.
export function InternalSession({ replay, onTeacher, children }: { replay: () => void; onTeacher?: () => void; children: ReactNode }) {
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
        {onTeacher && <button type="button" className="bar-link min-h-12" onClick={onTeacher}>{CLASS_ENTRY[language].teacher}</button>}
        <ShieldCheck size={36} color="#39713e" aria-hidden />
        <h1 className="text-2xl font-extrabold">{c.title}</h1>
        <strong>{c.limit}</strong><p>{c.audio}</p><p>{c.ai}</p><p>{c.classroom}</p>
        <label className="flex gap-3 items-start font-bold">
          <input className="w-6 h-6 shrink-0 accent-[#376535]" type="checkbox" checked={agreed}
            onChange={event => agree(event.target.checked)} />{c.agree}
        </label>
        <button className="btn-primary w-full h-auto min-h-12 whitespace-normal py-3" disabled={!agreed} onClick={() => setStage("pin")}>{c.start}</button>
        <button className="min-h-12 underline font-bold" onClick={replay}>{c.cancel}</button>
      </div>
    </div>
  </main>;
}
