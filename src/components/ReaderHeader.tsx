import { Clock3, ZoomIn, ZoomOut } from "lucide-react";
import "@fontsource/pt-serif/700.css";
import type { Book } from "@/lib/types";
import { READER_COPY } from "@/lib/readerCopy";
import { TYPE_MAX, TYPE_MIN } from "@/lib/readerSettings";
import { BackButton } from "./RoomControls";
import { CoinCounter } from "./CoinCounter";
import { ThemeToggle } from "./ThemeToggle";

/** A pair of small printer's ornaments. The second sprig faces the first. */
function Sprig() {
  return <svg className="reader-sprig" viewBox="0 0 72 28" aria-hidden="true" fill="currentColor">
    <path d="M2 15c24 0 34-8 51 0 5 2 10 3 15 2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M24 13c4-7 10-8 15-8-3 6-9 8-15 8Zm16-1c3-7 12-10 17-10-2 7-10 11-17 10Zm10 2c4 1 9 6 10 12-7-1-11-6-10-12Zm-20 0c4-1 10 2 14 8-6 0-12-3-14-8Z" />
    <path d="m65 4 1.7 3.4L70 9l-3.3 1.6L65 14l-1.7-3.4L60 9l3.3-1.6Z" />
  </svg>;
}

interface ReaderHeaderProps {
  book: Book;
  page: number;
  progress: number;
  elapsed: string;
  wpm: number;
  coins: number;
  fontSize: number;
  adjustType: (delta: number) => void;
  back: () => void;
  showSource?: () => void;
}

export function ReaderHeader({ book, page, progress, elapsed, wpm, coins, fontSize, adjustType, back, showSource }: ReaderHeaderProps) {
  const ui = READER_COPY[book.language];
  return <header className="reader-toolbar sticky z-20" lang={book.language}>
    <div className="reader-topline">
      <BackButton onClick={back} label={ui.back} />
      <div className="reader-book">
        <h1 className="reader-title" title={book.title}><Sprig /><span>{book.title}</span><Sprig /></h1>
        <p>
          {book.readingCategory === "reference" && <span>{ui.reference} · </span>}
          <span>{ui.pageOf(page, book.pages.length)}</span>
          {showSource && <> · <button type="button" className="reader-credit" aria-haspopup="dialog" onClick={showSource}>{ui.source}</button></>}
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
