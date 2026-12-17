import { useEffect, useRef, type ReactNode } from "react";
import { prefersReducedMotion } from "@/lib/motion";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";
import { BookJacket } from "./BookJacket";
import { BookserIcon } from "./BookserIcon";
import { useRubberBand } from "@/hooks/useRubberBand";
import type { Book, Language, ReadingSession } from "@/lib/types";
import type { AgeBand, LevelFit, PickBlock } from "@/lib/readingLevel";
import { kkPossessive } from "@/lib/shyraqLines";

/**
 * BookFeed: one shelf as a horizontal feed a child swipes through.
 * One book per card, the card snaps to the centre and its neighbours peek at the edges.
 * Scrolling is native (CSS scroll-snap); React never re-renders on scroll. The card in the
 * middle is marked with IntersectionObserver by setting attributes on the DOM directly.
 */

export interface FeedEntry {
  book: Book;
  band: AgeBand;
  fit: LevelFit;
  block: PickBlock;
  progress?: { completed: boolean; open?: ReadingSession };
  /** 0..100, where the open session stopped. */
  percent: number;
  /** The first-run mission waits on this card ("Continue the mission"). */
  mission?: boolean;
}

/** Card labels follow the language of the book, so a Kazakh tale speaks Kazakh. */
export const feedLabels: Record<Language, {
  read: string; resume: string; again: string; mission: string; done: string; fresh: string; challenge: string; mine: string;
  reference: string; locked: string; pages: (n: number) => string; ages: (band: AgeBand) => string;
  shelf: string; tales: string; adventure: string; science: string; games: string; position: (i: number, n: number) => string;
  previous: string; next: string;
  otherAges: string; allAges: (hidden: number) => string; fewerAges: string;
}> = {
  ru: {
    read: "Читать", resume: "Продолжить", again: "Перечитать", mission: "Продолжить миссию", done: "Прочитано", fresh: "Новая", challenge: "вызов", mine: "своя",
    reference: "справочный текст", locked: "Сначала прочитай книгу по возрасту",
    pages: n => `${n} стр.`, ages: band => `${band.replace("-", "–")} лет`,
    shelf: "Моя полка", tales: "Сказки", adventure: "Приключения", science: "Наука", games: "Книги-игры",
    position: (i, n) => `Книга ${i} из ${n}`,
    previous: "Предыдущая книга", next: "Следующая книга",
    otherAges: "Для другого возраста", allAges: n => `Показать книги для всех возрастов (ещё ${n})`, fewerAges: "Скрыть книги для старших и младших",
  },
  kk: {
    read: "Оқу", resume: "Жалғастыру", again: "Қайта оқу", mission: "Миссияны жалғастыру", done: "Оқылды", fresh: "Жаңа", challenge: "сын", mine: "өз кітабың",
    reference: "анықтамалық мәтін", locked: "Алдымен жасыңа лайық кітапты оқы",
    pages: n => `${n} бет`, ages: band => `${band.replace("-", "–")} жас`,
    shelf: "Менің сөрем", tales: "Ертегілер", adventure: "Шытырман оқиғалар", science: "Ғылым", games: "Ойын-кітаптар",
    position: (i, n) => `${n} кітаптың ${kkPossessive(i)}`,
    previous: "Алдыңғы кітап", next: "Келесі кітап",
    otherAges: "Басқа жасқа арналған", allAges: n => `Барлық жасқа арналған кітаптарды көрсету (тағы ${n})`, fewerAges: "Үлкендер мен кішілерге арналғанын жасыру",
  },
  en: {
    read: "Read", resume: "Continue", again: "Read again", mission: "Continue the mission", done: "Finished", fresh: "New", challenge: "challenge", mine: "yours",
    reference: "reference text", locked: "Read a book for your age first",
    pages: n => `${n} ${n === 1 ? "page" : "pages"}`, ages: band => `ages ${band.replace("-", "–")}`,
    shelf: "My shelf", tales: "Tales", adventure: "Adventures", science: "Science", games: "Game books",
    position: (i, n) => `Book ${i} of ${n}`,
    previous: "Previous book", next: "Next book",
    otherAges: "For other ages", allAges: n => `Show books for all ages (${n} more)`, fewerAges: "Hide books for much older or younger readers",
  },
};

const BLURB_MAX = 88;

/** The first sentence of a book, short enough for one line under the title. */
export function blurbFor(book: Pick<Book, "pages">): string {
  const text = (book.pages[0] ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const sentence = text.match(/^.*?[.!?…](?=\s|$)/u)?.[0] ?? text;
  if (sentence.length <= BLURB_MAX) return sentence;
  const cut = sentence.slice(0, BLURB_MAX);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 40)).replace(/[,;:\s]+$/u, "")}…`;
}

const RING_RADIUS = 17;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** Reading progress as a small flame ring on the cover. */
function ProgressRing({ percent, label }: { percent: number; label: string }) {
  const shown = Math.max(3, Math.min(100, percent));
  return <span className="feed-ring" role="img" aria-label={label}>
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <circle className="feed-ring-track" cx="20" cy="20" r={RING_RADIUS} />
      <circle className="feed-ring-fill" cx="20" cy="20" r={RING_RADIUS}
        strokeDasharray={`${(RING_LENGTH * shown) / 100} ${RING_LENGTH}`} />
    </svg>
    <span>{Math.round(percent)}%</span>
  </span>;
}

export function BookCard({ entry, fresh, index, sizes, onOpen, primary }: {
  entry: FeedEntry; fresh?: boolean; index: number; sizes: string; onOpen: (entry: FeedEntry, from?: HTMLElement) => void;
  /** The screen's main action (the first card of the shelf): marked for the design checks. */
  primary?: boolean;
}) {
  const { book, band, fit, block, progress, percent, mission } = entry;
  const t = feedLabels[book.language] ?? feedLabels.ru;
  const started = percent > 0 && !progress?.completed;
  const action = mission ? t.mission : progress?.open ? t.resume : progress?.completed ? t.again : t.read;
  const titleId = `feed-title-${book.id}`;
  const cueId = `feed-cue-${book.id}`;
  return (
    <article className="feed-card book-tile" role="listitem" lang={book.language} data-index={index}
      data-book-id={book.id} data-mission={mission ? "true" : undefined} data-blocked={block ? "true" : undefined} data-new={fresh ? "true" : undefined}>
      <button className="shelf-choice" data-primary={primary || undefined} onClick={event => onOpen(entry, event.currentTarget)} aria-labelledby={`${titleId} ${cueId}`}>
        <span className="feed-cover">
          <BookJacket book={book} sizes={sizes} />
          {started && <ProgressRing percent={percent} label={`${Math.round(percent)}%`} />}
          {progress?.completed && <span role="img" aria-label={t.done} className="shelf-done"><BookserIcon value="star" size={26} /></span>}
        </span>
        <span className="shelf-caption">
          <span className="book-tile-title" id={titleId}>{book.title}</span>
          <span className="feed-blurb">{blurbFor(book)}</span>
          <span className="shelf-tags">
            {fresh && <span data-tag="new">{t.fresh}</span>}
            <span data-tag={fit}>{t.ages(band)}</span>
            <span className="shelf-size">{t.pages(book.pages.length)}</span>
            {fit === "above" && <span data-tag="challenge">{t.challenge}</span>}
            {book.readingCategory === "reference" ? <span className="shelf-size">{t.reference}</span>
              : book.isCustom ? <span className="shelf-size">{t.mine}</span> : null}
          </span>
          {block
            ? <span className="shelf-locked" id={cueId}><BookserIcon value="🔒" size={18} line /> {t.locked}</span>
            : <span className="shelf-read-cue" id={cueId}>
                <Play size={22} strokeWidth={2.6} fill="currentColor" aria-hidden="true" />{action}
              </span>}
        </span>
      </button>
    </article>
  );
}

const MAX_DOTS = 10;

export function BookFeed({ id, heading, entries, language, highlightId, onOpen, children, primary, lead }: {
  id: string; heading: string; entries: FeedEntry[]; language: Language; highlightId?: string | null;
  onOpen: (entry: FeedEntry, from?: HTMLElement) => void; children?: ReactNode;
  /** One card before the books (a `.feed-card` with data-index 0), e.g. «Добавить свою книгу». */
  lead?: ReactNode;
  /** Its first card is the screen's main action (marked for the design checks). */
  primary?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const dots = useRef<HTMLOListElement>(null);
  const counter = useRef<HTMLOutputElement>(null);
  const t = feedLabels[language] ?? feedLabels.ru;
  const offset = lead ? 1 : 0;
  const count = entries.length + offset;
  // Past the first or the last book the row stretches and springs back instead of stopping dead.
  useRubberBand(scroller);

  // Scroll only this shelf. scrollIntoView would also move the page on iOS.
  const step = (direction: -1 | 1) => {
    const row = scroller.current;
    if (!row) return;
    const [first, second] = row.querySelectorAll<HTMLElement>(".feed-card");
    if (!second) return;
    const stride = second.offsetLeft - first.offsetLeft;
    if (stride <= 0) return;
    const target = Math.max(0, Math.min(count - 1, Math.round(row.scrollLeft / stride) + direction));
    row.scrollTo({ left: target * stride, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };

  // The card in the middle is marked on the DOM; no React state changes while the child swipes.
  useEffect(() => {
    const root = scroller.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const cards = Array.from(root.querySelectorAll<HTMLElement>(".feed-card"));
    if (cards.length === 0) return;
    // Several cards can be visible at once on a tablet. Use the scroll
    // limits, not the last card reported by IntersectionObserver, for arrows.
    const updateArrows = () => {
      if (previous.current) previous.current.disabled = root.scrollLeft <= 1;
      if (next.current) next.current.disabled = root.scrollLeft + root.clientWidth >= root.scrollWidth - 1;
    };
    updateArrows();
    root.addEventListener("scroll", updateArrows, { passive: true });
    const size = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(updateArrows);
    size?.observe(root);
    size?.observe(cards[0]);
    const observer = new IntersectionObserver(items => {
      for (const item of items) {
        const card = item.target as HTMLElement;
        const index = Number(card.dataset.index);
        const active = item.intersectionRatio >= 0.6;
        if (active) card.dataset.active = "true"; else delete card.dataset.active;
        const dot = dots.current?.children[index] as HTMLElement | undefined;
        if (dot) { if (active) dot.dataset.active = "true"; else delete dot.dataset.active; }
        if (active) {
          if (counter.current) counter.current.textContent = t.position(index + 1, cards.length);
        }
      }
    }, { root, threshold: [0.6] });
    cards.forEach(card => observer.observe(card));
    return () => {
      observer.disconnect();
      size?.disconnect();
      root.removeEventListener("scroll", updateArrows);
    };
  }, [entries, t]);

  return (
    <section className="book-feed-section" aria-labelledby={id}>
      <div className="feed-top" lang={language}>
        <h3 id={id} className="book-feed-heading">{heading}</h3>
        {count > 1 && <div className="feed-arrows" role="group" aria-labelledby={id}>
          <button type="button" ref={previous} aria-label={t.previous} aria-controls={id + "-row"} onClick={() => step(-1)}>
            <ChevronLeft size={24} aria-hidden="true" />
          </button>
          <button type="button" ref={next} aria-label={t.next} aria-controls={id + "-row"} onClick={() => step(1)}>
            <ChevronRight size={24} aria-hidden="true" />
          </button>
        </div>}
      </div>
      <div className="book-feed" id={id + "-row"} ref={scroller} role="list">
        {lead}
        {entries.map((entry, index) => <BookCard key={entry.book.id} entry={entry} index={index + offset} onOpen={onOpen} primary={primary && index === 0}
          fresh={entry.book.id === highlightId} sizes="(min-width: 64rem) 22rem, (min-width: 44rem) 34rem, 76vw" />)}
        {children}
      </div>
      {count > 1 && (count <= MAX_DOTS
        ? <ol className="feed-dots" ref={dots} aria-hidden="true">{lead && <li />}{entries.map(entry => <li key={entry.book.id} />)}</ol>
        : <output className="feed-counter" ref={counter} aria-live="off">{t.position(1, count)}</output>)}
    </section>
  );
}
