import { useLayoutEffect, useState, type ReactNode } from "react";
import { BookOpen, Mic, Sparkles, Users, PlayCircle } from "lucide-react";
import { CLASS_ENTRY } from "@/lib/classEntry";
import { WelcomeHeader } from "./WelcomeHeader";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { BACKGROUND_GRACE_MS } from "@/lib/parentGate";
import { beginReview, endReview } from "@/lib/reviewSession";
import { ParentGate } from "./ParentGate";
import { useParentAccess } from "./ParentAccess";

const copy = {
  ru: {
    title: "Перед чтением",
    limit: "Bookser сохранит профиль, имя, прогресс и монеты. Для рейтинга лучше выбрать псевдоним.",
    audio: "При чтении вслух и разговоре сервер Bookser распознаёт голос. Для озвучивания текст может передаваться в ElevenLabs. Не называйте в разговоре адрес или телефон.",
    ai: "Приложение проверяет пересказ и ответы на устройстве. OpenAI может получить готовую тему или отрывок из встроенной библиотеки для подготовки подсказок. Снимки страниц распознаются на устройстве.",
    classroom: "Для входа в класс нужно разрешение учителя. Во время соревнований учитель и участники класса видят номер места, скорость чтения и число верных ответов.",
    agree: "Я родитель или законный представитель. Разрешаю такую обработку на время этого сеанса.",
    start: "Подтвердить родительским кодом", cancel: "Посмотреть вступление",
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
  const { language } = useGuidePreferences();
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
  return <main className="bs-start" lang={language} aria-labelledby="bs-privacy">
    <div className="bs-wrap bs-consent">
      <WelcomeHeader onLanguage={() => agree(false)} />
      {onTeacher && <button type="button" className="bs-link" onClick={onTeacher}>{CLASS_ENTRY[language].teacher}</button>}
      <h1 id="bs-privacy">{c.title}</h1>
      <div className="bs-details">
        <p><BookOpen aria-hidden />{c.limit}</p>
        <p><Mic aria-hidden />{c.audio}</p>
        <p><Sparkles aria-hidden />{c.ai}</p>
        <p><Users aria-hidden />{c.classroom}</p>
      </div>
      <label className="bs-agree">
        <input type="checkbox" checked={agreed} onChange={event => agree(event.currentTarget.checked)} />{c.agree}
      </label>
      <button type="button" className="bs-action" disabled={!agreed} onClick={() => setStage("pin")}>{c.start}</button>
      <button type="button" className="bs-movie" onClick={replay}><PlayCircle size={18} aria-hidden />{c.cancel}</button>
    </div>
  </main>;
}
