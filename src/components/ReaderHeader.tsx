import { ChevronLeft, ChevronRight, Check, Clock3, ZoomIn, ZoomOut } from "lucide-react";
import { ReaderTitle } from "./ReaderTitle";
import type { Book, Language } from "@/lib/types";
import { READER_COPY } from "@/lib/readerCopy";
import { TYPE_MAX, TYPE_MIN } from "@/lib/readerSettings";
import { BackButton } from "./RoomControls";
import { CoinCounter } from "./CoinCounter";
import { ThemeToggle } from "./ThemeToggle";

interface ReaderHeaderProps {
  book: Book;
  language: Language;
  page: number;
  progress: number;
  elapsed: string;
  wpm: number;
  coins: number;
  fontSize: number;
  adjustType: (delta: number) => void;
  back: () => void;
  turns?: { prev: () => void; next: () => void; ready: boolean };
  showSource?: () => void;
}

export function ReaderHeader({ book, language, page, progress, elapsed, wpm, coins, fontSize, adjustType, back, showSource, turns }: ReaderHeaderProps) {
  const ui = READER_COPY[language];
  return <header className="reader-toolbar sticky z-20" lang={language}>
    <div className="reader-topline">
      <BackButton onClick={back} label={ui.back} />
      <div className="reader-book">
        <h1 className="reader-title" lang={book.language} title={book.title}><ReaderTitle title={book.title} /></h1>
        <p>
          {book.readingCategory === "reference" && <span>{ui.reference} · </span>}
          <span className="reader-page-caption">{ui.pageOf(page, book.pages.length)}</span>
          {showSource && <><span className="reader-page-divider"> · </span><button type="button" className="reader-credit" aria-haspopup="dialog" onClick={showSource}>{ui.source}</button></>}
        </p>
      </div>
      <div className="type-controls" role="group" aria-label={ui.typeSize}>
        <button type="button" disabled={fontSize <= TYPE_MIN} onClick={() => adjustType(-2)}
          aria-label={ui.smallerTitle} title={ui.smallerTitle} aria-controls="reader-passage">
          <ZoomOut size={22} aria-hidden="true" />
        </button>
        <output aria-label={ui.fontSize} aria-live="polite">{fontSize}<span className="sr-only"> {ui.pixels}</span></output>
        <button type="button" disabled={fontSize >= TYPE_MAX} onClick={() => adjustType(2)}
          aria-label={ui.largerTitle} title={ui.largerTitle} aria-controls="reader-passage">
          <ZoomIn size={22} aria-hidden="true" />
        </button>
      </div>
      {turns && <nav className="reader-turns" aria-label={ui.pages}>
        <button type="button" disabled={page === 1} aria-label={ui.prev} onClick={turns.prev}>
          <ChevronLeft aria-hidden="true" />
        </button>
        <span aria-live="polite" aria-atomic="true">{page} / {book.pages.length}</span>
        <button type="button" aria-label={page === book.pages.length ? ui.finish : turns.ready ? ui.next : ui.unchecked}
          onClick={turns.next}>
          {page === book.pages.length ? <Check aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
        </button>
      </nav>}
      <ThemeToggle labels={ui.theme} />
      <div className="reader-meter">
        <div className="reader-meter-stats">
          <span className="meter-caption"><strong>{progress}%</strong><span className="meter-qualifier"> {ui.percentRead}</span></span>
          <span className="reader-clock"><Clock3 size={15} aria-hidden="true" />{elapsed} · {wpm} {ui.wpm}</span>
        </div>
        <div role="progressbar" aria-label={ui.progressLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}
          aria-valuetext={ui.progressText(progress, page, book.pages.length)} className="reader-progress">
          <div data-empty={progress === 0} style={{ width: `${progress}%` }} />
        </div>
        <CoinCounter coins={coins} />
      </div>
    </div>
  </header>;
}
