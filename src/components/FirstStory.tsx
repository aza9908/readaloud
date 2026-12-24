import { useEffect, useRef } from "react";
import { ArrowRight, BookOpen, ChevronDown, Globe2, Mic, PlayCircle, UsersRound } from "lucide-react";
import { FREE_COPY } from "@/lib/freeReading";
import { LANGUAGES, type Language } from "@/lib/types";
import { Bookser } from "@/shyrak/Bookser";
import { GoldButton } from "@/shyrak/ui";
import book from "@/assets/objects/book.webp";
import "@/shyrak/shyrak.css";
import "@/shyrak/avatar-sparks.css";
import "./FirstStory.css";

const guide = {
  ru: {
    title: "Как открыть сказку?", hint: "Выбери сказку. Под обложкой две кнопки.",
    aloud: "Я буду подсвечивать слова.", self: "Листай страницы в своём темпе.",
    next: "К сказкам", busy: "Открываем…", replay: "Посмотреть вступление",
    account: "Войти в аккаунт или класс", lang: "Язык",
  },
  kk: {
    title: "Ертегіні қалай ашамын?", hint: "Ертегіні таңда. Мұқабаның астында екі батырма бар.",
    aloud: "Оқыған сөздеріңді белгілеп отырамын.", self: "Беттерді өзің қалаған кезде аудар.",
    next: "Ертегілерге өту", busy: "Ашылуда…", replay: "Кіріспені көру",
    account: "Аккаунтқа немесе сыныпқа кіру", lang: "Тіл",
  },
  en: {
    title: "How do I open a story?", hint: "Pick a story. Look for two buttons below the cover.",
    aloud: "I’ll highlight the words as you read.", self: "Turn the pages at your own pace.",
    next: "See stories", busy: "Opening…", replay: "Watch the intro",
    account: "Sign in or join a class", lang: "Language",
  },
};

type Props = {
  language: Language;
  setLanguage: (language: Language) => void;
  replay: () => void;
  onContinue?: () => void;
  onAccount?: () => void;
  accountBusy?: boolean;
  busy?: boolean;
  error?: string | null;
  logo?: string;
};

// A single optional glance after the film. The two shelf controls are
// illustrated here. Only the actual shelf can start a reading session.
export function FirstStory({ language, setLanguage, replay, onContinue, onAccount, accountBusy, busy, error, logo }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  const c = guide[language];
  const labels = FREE_COPY[language];

  return <main className="fs-night" lang={language} aria-labelledby="fs-heading">
    <div className="fs-shell">
      <header className="fs-header">
        <div className="fs-brand"><img src={logo ?? "/icon-180.png"} alt="" />Bookser</div>
        <button type="button" className="fs-link fs-replay" onClick={replay} disabled={accountBusy}
          aria-label={c.replay} title={c.replay}>
          <PlayCircle size={23} aria-hidden /><span>{c.replay}</span>
        </button>
        <label className="fs-locale">
          <Globe2 size={18} aria-hidden />{LANGUAGES.find(l => l.value === language)?.label}<ChevronDown size={15} aria-hidden />
          <select value={language} aria-label={c.lang} onChange={e => setLanguage(e.target.value as Language)}>
            {LANGUAGES.map(l => <option lang={l.value} value={l.value} key={l.value}>{l.label}</option>)}
          </select>
        </label>
      </header>

      <div className="fs-guide">
        <div className="fs-scene" aria-hidden="true">
          <div className="fs-character sh-shelf-mascot"><Bookser mood="hello" readingLight={.6} /></div>
          <img className="fs-book" src={book} alt="" draggable={false} width="224" height="224" />
        </div>
        <section className="fs-copy">
          <h1 tabIndex={-1} id="fs-heading" ref={title}>{c.title}</h1>
          <p>{c.hint}</p>
          <dl className="fs-modes">
            <div>
              <dt><Mic size={24} aria-hidden />{labels.aloud}</dt>
              <dd>{c.aloud}</dd>
            </div>
            <div>
              <dt><BookOpen size={24} aria-hidden />{labels.self}</dt>
              <dd>{c.self}</dd>
            </div>
          </dl>
          {onContinue && <GoldButton className="fs-primary" data-open="shelf" onClick={onContinue} disabled={busy}>
            {busy ? c.busy : c.next}<ArrowRight size={22} aria-hidden />
          </GoldButton>}
          {onAccount && <button type="button" className="fs-link fs-account" data-open="roles" disabled={accountBusy}
            onClick={onAccount}><UsersRound size={19} aria-hidden />{c.account}</button>}
          {error && <p role="alert">{error}</p>}
        </section>
      </div>
    </div>
  </main>;
}
