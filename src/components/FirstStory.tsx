import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BookOpen, ChevronDown, ChevronRight, Globe2, PlayCircle, Star, UsersRound } from "lucide-react";
import { LANGUAGES, type Language } from "@/lib/types";
import { Bookser } from "@/shyrak/Bookser";
import { GoldButton, WoodButton } from "@/shyrak/ui";
import "@/shyrak/shyrak.css";
import hen from "@/assets/library/kurochka-cover.webp";
import hen1 from "@/assets/library/kurochka-01.webp";
import bun from "@/assets/library/bauyrsaq-cover.webp";
import bun1 from "@/assets/library/bauyrsaq-01.webp";
import man from "@/assets/library/gingerbread-cover.webp";
import man1 from "@/assets/library/gingerbread-01.webp";
import "./FirstStory.css";

// One illustrated passage per edition. No other pages are loaded by this route.
export const stories = {
  ru: {
    id: "bookser-library-folk-ru-kurochka-ryaba", title: "Курочка Ряба", cover: hen, art: hen1,
    text: "Жили-были дед да баба. Была у них курочка Ряба.", target: "Ряба",
    question: "Как звали курочку?", clue: "Её имя начинается на «Ря».", praise: "Да, Ряба! Звезда твоя.",
  },
  kk: {
    id: "bookser-library-folk-kk-bauyrsaq", title: "Бауырсақ", cover: bun, art: bun1,
    text: "Ертеде бір шал мен кемпір болыпты. Бір күні кемпір қазанға бауырсақ пісіріпті.", target: "бауырсақ",
    question: "Кемпір не пісірді?", clue: "«Бау» деп басталатын сөзді тап.", praise: "Дұрыс, бауырсақ! Жұлдыз сенікі.",
  },
  en: {
    id: "bookser-library-folk-en-gingerbread-man", title: "The Gingerbread Man", cover: man, art: man1,
    text: "Once upon a time, a little old woman baked a gingerbread man.", target: "woman",
    question: "Who baked the gingerbread man?", clue: "Look for the word after “old”.", praise: "Yes, the woman! You found a star.",
  },
};
const strings = {
  ru: {
    choose: "Какую сказку откроем?", intro: "Прочитай пару строк и найди ответ в тексте.",
    replay: "Посмотреть вступление", account: "Войти в аккаунт или класс", back: "К сказкам", lang: "Язык",
    tap: "Нажми на слово с ответом.", read: "Читать вслух", more: "Другая сказка", retry: "Ещё раз",
    earned: "Звезда получена", find: "Найди звезду", busy: "Открываем…",
  },
  kk: {
    choose: "Қай ертегіні оқимыз?", intro: "Бір-екі жолды оқып, мәтіннен жауапты тап.",
    replay: "Кіріспені көру", account: "Аккаунтқа немесе сыныпқа кіру", back: "Ертегілерге", lang: "Тіл",
    tap: "Жауап болатын сөзді бас.", read: "Дауыстап оқу", more: "Басқа ертегі", retry: "Тағы бір рет",
    earned: "Жұлдыз сенікі", find: "Жұлдызды тап", busy: "Ашылуда…",
  },
  en: {
    choose: "Which story shall we open?", intro: "Read a few lines and find the answer in the story.",
    replay: "Watch the intro", account: "Sign in or join a class", back: "Stories", lang: "Language",
    tap: "Tap the answer in the story.", read: "Read aloud", more: "Another story", retry: "Try again",
    earned: "Star earned", find: "Find a star", busy: "Opening…",
  },
};
type Props = {
  language: Language;
  setLanguage: (language: Language) => void;
  replay: () => void;
  onAccount?: () => void;
  onRead?: (id: string) => void;
  accountBusy?: boolean;
  busy?: boolean;
  error?: string | null;
  logo?: string;
};

export function isStoryAnswer(word: string, target: string) {
  return word.replace(/[^\p{L}]/gu, "").toLowerCase() === target.toLowerCase();
}

export function FirstStory({ language, setLanguage, onAccount, onRead, replay, busy, accountBusy, error, logo }: Props) {
  const [selected, choose] = useState<Language | null>(null);
  const [attempt, setAttempt] = useState<number | null>(null);
  const [found, setFound] = useState<Language[]>([]);
  const main = useRef<HTMLElement>(null);
  const lang = selected ?? language;
  const c = strings[lang];
  const story = stories[lang];
  const words = story.text.split(" ");
  const hit = attempt !== null && isStoryAnswer(words[attempt], story.target);
  function open(next: Language | null) {
    choose(next);
    setAttempt(null);
  }
  function answer(index: number) {
    if (hit) return;
    setAttempt(index);
    if (isStoryAnswer(words[index], story.target) && !found.includes(lang))
      setFound(old => old.includes(lang) ? old : [...old,lang]);
  }
  useEffect(() => {
    if (!main.current) return;
    main.current.scrollTop = 0;
    main.current.querySelector("h1")?.focus({ preventScroll: true });
  }, [selected]);

  const other = (["kk","ru","en"] as Language[]).filter(l => l !== language);
  return <main className="fs-night" ref={main} lang={lang} aria-labelledby="fs-heading">
    <div className="fs-shell">
      <header className="fs-header">
        {selected ? <>
          <WoodButton className="fs-back" disabled={accountBusy} onClick={() => open(null)}>
            <ArrowLeft size={19} aria-hidden />{c.back}
          </WoodButton>
          <span className="fs-star" role="img" aria-label={hit ? c.earned : c.find} data-lit={hit}>
            <Star size={35} strokeWidth={1.8} fill={hit ? "currentColor" : "none"} aria-hidden />
          </span>
        </> : <>
          <div className="fs-brand"><img src={logo ?? "/icon-180.png"} alt="" />Bookser</div>
          <label className="fs-locale">
            <Globe2 size={18} aria-hidden />{LANGUAGES.find(l => l.value === lang)?.label}<ChevronDown size={15} aria-hidden />
            <select value={lang} aria-label={c.lang} onChange={e => setLanguage(e.target.value as Language)}>
              {LANGUAGES.map(l => <option lang={l.value} value={l.value} key={l.value}>{l.label}</option>)}
            </select>
          </label>
        </>}
      </header>

      {!selected ? <section className="fs-pick">
        <div className="sh-shelf-mascot fs-character">
          <Bookser mood={found.length ? "celebrate" : "hello"} readingLight={.35 + found.length * .2} />
        </div>
        <h1 tabIndex={-1} id="fs-heading">{c.choose}</h1>
        <p className="sh-shelf-line">{c.intro}</p>
        <div className="fs-books">
          {[language, ...other].map(l => <button type="button" key={l} lang={l} onClick={() => open(l)}>
            <img className="fs-cover" src={stories[l].cover} alt="" width="960" height="640" />
            <span className="fs-book-label">
              <small>{LANGUAGES.find(item => item.value === l)?.label}</small>
              <strong>{stories[l].title}</strong>
            </span>
            {found.includes(l) ? <span className="fs-earned" role="img" aria-label={strings[l].earned}>
              <Star size={27} fill="currentColor" aria-hidden /></span> :
              <span className="fs-arrow"><ChevronRight size={22} aria-hidden /></span>}
          </button>)}
        </div>
        <div className="fs-links">
          <button type="button" className="fs-link" onClick={replay}><PlayCircle size={19} aria-hidden />{c.replay}</button>
          {onAccount && <button type="button" className="fs-link" data-open="roles" disabled={accountBusy}
            onClick={onAccount}><UsersRound size={19} aria-hidden />{c.account}</button>}
        </div>
      </section> : <section className="fs-quest">
        <div className="fs-kicker"><BookOpen size={17} aria-hidden />{story.title}</div>
        <h1 id="fs-heading" tabIndex={-1}>{story.question}</h1>
        <article className="fs-sheet">
          <img src={story.art} alt="" width="960" height="640" />
          <div role="group" className="fs-words" aria-label={story.text}>
            {words.map((word,i) => <button type="button" key={i}
              aria-pressed={i === attempt} aria-disabled={hit} data-hit={hit && i === attempt}
              onClick={() => answer(i)}><span>{word}</span></button>)}
          </div>
        </article>
        <div className="fs-feedback">
          <Bookser mood={hit ? "celebrate" : attempt !== null ? "think" : "hello"} readingLight={hit ? .95 : .3} />
          <span role="status" aria-live="polite">{hit ? story.praise : attempt !== null ? story.clue : c.tap}</span>
        </div>
        <div className="fs-controls">
          {hit && <GoldButton className="fs-primary" data-open="another" onClick={() => open(null)}>{c.more}<ChevronRight size={21} aria-hidden /></GoldButton>}
          {onRead ? <button type="button" className="fs-link" data-open="read" disabled={busy} onClick={() => onRead(story.id)}>
            <BookOpen size={19} aria-hidden />{busy ? c.busy : c.read}
          </button> : hit && <button type="button" className="fs-link" data-open="restart" onClick={() => setAttempt(null)}>{c.retry}</button>}
        </div>
        {error && <p role="alert">{error}</p>}
      </section>}
    </div>
  </main>;
}
