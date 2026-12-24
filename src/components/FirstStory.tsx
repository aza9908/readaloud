import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, ChevronRight, Globe2, PlayCircle, UsersRound } from "lucide-react";
import { LANGUAGES, type Language } from "@/lib/types";
import flame from "@/assets/companions/shyraq-flame.webp";
import star from "@/assets/objects/star.webp";
import hen from "@/assets/library/kurochka-cover.webp";
import hen1 from "@/assets/library/kurochka-01.webp";
import hen2 from "@/assets/library/kurochka-02.webp";
import bun from "@/assets/library/bauyrsaq-cover.webp";
import bun1 from "@/assets/library/bauyrsaq-01.webp";
import bun2 from "@/assets/library/bauyrsaq-02.webp";
import man from "@/assets/library/gingerbread-cover.webp";
import man1 from "@/assets/library/gingerbread-01.webp";
import man2 from "@/assets/library/gingerbread-02.webp";
import "./FirstStory.css";

export const stories = {
  ru: {
    id: "bookser-library-folk-ru-kurochka-ryaba", title: "Курочка Ряба", art: hen,
    tasks: [
      { text: "Жили-были дед да баба. Была у них курочка Ряба.", target: "Ряба", art: hen1,
        question: "Нажми на слово «Ряба»", clue: "Поищи имя курочки в конце второго предложения." },
      { text: "Снесла курочка яичко. Яичко не простое, а золотое!", target: "золотое", art: hen2,
        question: "Какое яичко снесла курочка?", clue: "Найди слово, которое начинается на «зол»." },
    ],
  },
  kk: {
    id: "bookser-library-folk-kk-bauyrsaq", title: "Бауырсақ", art: bun,
    tasks: [
      { text: "Ертеде бір шал мен кемпір болыпты. Бір күні кемпір қазанға бауырсақ пісіріпті.", target: "бауырсақ", art: bun1,
        question: "«Бауырсақ» сөзін бас", clue: "Екінші сөйлемнен «бау» деп басталатын сөзді тап." },
      { text: "Кемпір бауырсақты терезеге суытуға қойыпты.", target: "терезеге", art: bun2,
        question: "Кемпір бауырсақты қайда қойды?", clue: "«Тер» деп басталатын сөзді ізде." },
    ],
  },
  en: {
    id: "bookser-library-folk-en-gingerbread-man", title: "The Gingerbread Man", art: man,
    tasks: [
      { text: "Once upon a time, a little old woman baked a gingerbread man.", target: "gingerbread", art: man1,
        question: "Tap the word “gingerbread”", clue: "Look just before the word “man”." },
      { text: "Out jumped the gingerbread man! He ran out of the kitchen and down the road.", target: "road", art: man2,
        question: "What did he run down?", clue: "Find the word that starts with “ro”." },
    ],
  },
};
const strings = {
  ru: {
    choose: "Какую сказку откроем?", intro: "В словах спрятаны две звезды. Давай зажжём их вместе!",
    replay: "Посмотреть вступление ещё раз", account: "Войти в аккаунт или класс", back: "К сказкам", lang: "Язык",
    find: "Прочитай строчки и найди нужное слово.", tap: "Нажми на ответ в тексте.", first: "Верно! Первая звезда зажглась.", both: "Обе звезды горят! Что будет дальше?",
    more: "За второй звездой", read: "Читать вслух", next: "Читать дальше", skip: "Сразу к сказке",
    earned: "Зажглось звёзд", page: "Страница", prev: "Назад", forward: "Дальше", done: "Ещё сказка", busy: "Открываем…",
  },
  kk: {
    choose: "Қай ертегіні оқимыз?", intro: "Шыраққа екі жұлдызды жағуға көмектес. Оларды сөздердің ішінен тап!",
    replay: "Кіріспені қайта көру", account: "Аккаунтқа немесе сыныпқа кіру", back: "Ертегілерге", lang: "Тіл",
    find: "Мәтінді оқып, керекті сөзді тап.", tap: "Жауабын мәтіннен таңда.", first: "Дұрыс! Бірінші жұлдыз жанды.", both: "Екі жұлдыз да жанды! Әрі қарай не болады?",
    more: "Екінші жұлдызды іздеу", read: "Дауыстап оқу", next: "Оқуды жалғастыру", skip: "Бірден ертегіге өту",
    earned: "Жанған жұлдыздар", page: "Бет", prev: "Артқа", forward: "Әрі қарай", done: "Тағы бір ертегі", busy: "Ашылуда…",
  },
  en: {
    choose: "Which story shall we open?", intro: "Help Shyraq light up two stars. Find them hiding in the words!",
    replay: "Watch the intro again", account: "Sign in or join a class", back: "Stories", lang: "Language",
    find: "Read the lines and find the word.", tap: "Tap the answer in the story.", first: "That’s it! The first star is shining.", both: "Both stars are shining! What happens next?",
    more: "Find the second star", read: "Read aloud", next: "Keep reading", skip: "Go straight to the story",
    earned: "Stars lit", page: "Page", prev: "Back", forward: "Next", done: "Another story", busy: "Opening…",
  },
};

export type StoryPages = Record<Language, { text: string; image: string }[]>;
type Props = {
  language: Language;
  setLanguage: (language: Language) => void;
  replay: () => void;
  onAccount?: () => void;
  accountBusy?: boolean;
  busy?: boolean;
  error?: string | null;
  logo?: string;
} & ({ onRead: (id: string) => void; pages?: never } | { pages: StoryPages; onRead?: never });

export function isStoryAnswer(word: string, target: string) {
  return word.replace(/[^\p{L}]/gu, "").toLowerCase() === target.toLowerCase();
}

function Lights({ count, label }: { count: number; label: string }) {
  return <div className="fs-stars" role="img" aria-label={label + " " + count + "/2"}>
    {[1,2].map(n => <img key={n} data-lit={n <= count} src={star} alt="" />)}
  </div>;
}

export function FirstStory({ language, setLanguage, onAccount, onRead, replay, busy, accountBusy, error, pages, logo }: Props) {
  const [selected, choose] = useState<Language | null>(null);
  const [round, startRound] = useState(0);
  const [attempt, setAttempt] = useState<number | null>(null);

  const [page, setPage] = useState<number | null>(null);
  const main = useRef<HTMLElement>(null);
  const lang = selected ?? language;
  const c = strings[lang];
  const story = stories[lang];
  const task = story.tasks[round];
  const words = task.text.split(" ");
  const hit = attempt !== null && isStoryAnswer(words[attempt], task.target);
  const completed = round === 1 && hit;
  const sheets = pages?.[lang];
  const current = page !== null ? sheets?.[page] : undefined;

  function reset(next: Language | null) {
    choose(next);
    startRound(0);
    setAttempt(null);
    setPage(null);
  }
  function read() {
    if (onRead) onRead(story.id);
    else if (sheets) {
      // Keep the end of page two when a question only used part of it.
      const reached = hit && sheets[round].text === task.text ? round + 1 : round;
      setPage(Math.min(reached, sheets.length - 1));
    }
  }
  useEffect(() => {
    if (!main.current) return;
    main.current.scrollTop = 0;
    main.current.querySelector("h1")?.focus({ preventScroll: true });
  }, [selected, round, page]);

  const other = (["kk","ru","en"] as Language[]).filter(l => l !== language);
  return <main className="fs-night" ref={main} lang={lang} aria-labelledby="fs-heading">
    <div className="fs-shell">
      <header className="fs-header">
        {selected ? <button type="button" disabled={accountBusy} className="fs-link" onClick={() => reset(null)}>
          <ArrowLeft size={20} aria-hidden />{c.back}</button> :
          <div className="fs-brand"><img src={logo ?? "/icon-180.png"} alt="" />Bookser</div>}
        {!selected ? <label className="fs-locale">
          <Globe2 size={18} aria-hidden />{LANGUAGES.find(l => l.value === lang)?.label}<ChevronDown size={15} aria-hidden />
          <select value={lang} aria-label={c.lang} onChange={e => setLanguage(e.target.value as Language)}>
            {LANGUAGES.map(l => <option lang={l.value} value={l.value} key={l.value}>{l.label}</option>)}
          </select>
        </label> : current && sheets ? <span>{c.page} {Number(page) + 1} / {sheets.length}</span>
          : <Lights label={c.earned} count={round + Number(hit)} />}
      </header>

      {!selected ? <section className="fs-pick">
        <div className="fs-character" aria-hidden="true">
          <img src={star} alt="" /><img src={flame} alt="" /><img src={star} alt="" />
        </div>
        <h1 tabIndex={-1} id="fs-heading">{c.choose}</h1>
        <p>{c.intro}</p>
        <div className="fs-books">
          {[language, ...other].map(l => <button type="button" key={l} lang={l} onClick={() => reset(l)}>
            <img className="fs-cover" src={stories[l].art} alt="" width="960" height="640" />
            <span className="fs-book-label">
              <small>{LANGUAGES.find(item => item.value === l)?.label}</small>
              <strong>{stories[l].title}</strong>
            </span>
            <span className="fs-arrow"><ChevronRight size={22} aria-hidden /></span>
          </button>)}
        </div>
        <div className="fs-links">
          <button type="button" className="fs-link" onClick={replay}><PlayCircle size={19} aria-hidden />{c.replay}</button>
          {onAccount && <button type="button" className="fs-link" data-open="roles" disabled={accountBusy}
            onClick={onAccount}><UsersRound size={19} aria-hidden />{c.account}</button>}
        </div>
      </section> : current && sheets && page !== null ?
        <section className="fs-reading" key={page}>
          <h1 id="fs-heading" tabIndex={-1}>{story.title}</h1>
          <article className="fs-sheet">
            <img src={current.image} alt="" width="960" height="640" />
            <p>{current.text}</p>
          </article>
          <div className="fs-controls">
            <button type="button" className="fs-link" disabled={!page} onClick={() => setPage(page - 1)}><ArrowLeft size={20} aria-hidden />{c.prev}</button>
            <button type="button" className="fs-primary" onClick={() => page === sheets.length - 1 ? reset(null) : setPage(page + 1)}>
              {page === sheets.length - 1 ? c.done : c.forward}<ArrowRight size={20} aria-hidden />
            </button>
          </div>
        </section> :
        <section key={round} className="fs-quest">
          <div className="fs-kicker"><BookOpen size={17} aria-hidden />{story.title}</div>
          <h1 id="fs-heading" tabIndex={-1}>{task.question}</h1>
          <article className="fs-sheet">
            <img src={task.art} alt="" width="960" height="640" />
            <div role="group" className="fs-words" aria-label={task.text}>
              {words.map((word,i) => <button type="button" key={i}
                aria-pressed={i === attempt} aria-disabled={hit} data-hit={hit && i === attempt}
                onClick={() => { if (!hit) { setAttempt(i); } }}>
                <span>{word}</span>
              </button>)}
            </div>
          </article>
          <div className="fs-feedback" role="status" aria-live="polite">
            <img src={flame} alt="" />
            <span>{hit ? (completed ? c.both : c.first) : attempt !== null ? task.clue : round === 0 ? c.find : c.tap}</span>
          </div>
          {hit && !completed ? <button className="fs-primary" type="button" onClick={() => {
            startRound(1); setAttempt(null);
          }}>{c.more}<ArrowRight size={20} aria-hidden /></button> :
            <button type="button" className={completed ? "fs-primary" : "fs-link"} disabled={busy} onClick={read}>
              <BookOpen size={19} aria-hidden />{busy ? c.busy : completed ? (onRead ? c.read : c.next) : c.skip}
            </button>}
          {error && <p role="alert">{error}</p>}
        </section>}
    </div>
  </main>;
}
