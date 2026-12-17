/**
 * «Мои книги» as standalone pieces that any shell can mount (the shelf today, another layout
 * later): the add button, the own-books row and the «how shall we read» chooser. They hold no
 * shelf state of their own; the page passes the entries and the callbacks.
 */
import type { ReactNode } from "react";
import { Camera, Ear, Glasses, Mic } from "lucide-react";
import { useLocation } from "wouter";
import { BookCard, BookFeed, type FeedEntry } from "./BookFeed";
import { CloseButton, RoomSheet } from "./RoomControls";
import { expandInto } from "@/lib/motion";
import { myBooksCopy } from "@/lib/myBooksCopy";
import type { Book, Language } from "@/lib/types";
import { readModePath } from "@/lib/myBooks";
export { isOwnBook, readModePath, starterCopy, type ReadMode } from "@/lib/myBooks";

/**
 * «Добавить свою книгу» as a book-sized card: the first card of «Мои книги» on the shelf and in the
 * Market, so a child finds it before any book (owner 2026-12-18, «где функция добавить свою книгу»).
 * One tap opens the photo step of OwnTaleDialog.
 */
export function AddMyBookCard({ language, onClick, index = 0, as = "article", primary }: {
  language: Language; onClick: () => void; index?: number; as?: "article" | "li";
  /** The screen's main action (marked for the design checks): the shelf's first card. */
  primary?: boolean;
}) {
  const t = myBooksCopy[language];
  const Tag = as;
  return <Tag className="feed-card add-card" role={as === "article" ? "listitem" : undefined} data-index={index} lang={language}>
    <button type="button" className="add-book my-books-add add-card-button" data-primary={primary || undefined} aria-label={t.add} aria-describedby={`add-card-hint-${as}`} onClick={onClick}>
      <span className="add-card-art" aria-hidden="true"><span className="add-card-lens"><Camera size={44} strokeWidth={2.2} /></span></span>
      <span className="add-card-title" aria-hidden="true">{t.add}</span>
      <span className="add-card-hint" id={`add-card-hint-${as}`}>{t.scanHint}</span>
      <span className="add-card-cue" aria-hidden="true"><Camera size={20} strokeWidth={2.6} />{t.scan}</span>
    </button>
  </Tag>;
}

/** The row: the add card first, then the family's own books, newest first. A new child gets Bookser's
 * invitation with the same action in a compact bubble, so the shelf below stays on the first screen. */
export function MyBooksRow({ entries, language, wide, highlightId, onOpen, onAdd, mascot }: {
  entries: FeedEntry[]; language: Language; wide: boolean; highlightId?: string | null;
  onOpen: (entry: FeedEntry, from?: HTMLElement) => void; onAdd: () => void;
  /** Bookser beside the invitation when the row is empty (the shell decides which picture). */
  mascot?: ReactNode;
}) {
  const t = myBooksCopy[language];
  const heading = <h3 id="shelf-my-heading" className="book-feed-heading">{t.shelf}</h3>;
  // The add card leads the row and is the shelf's main action; the books follow it.
  const add = <AddMyBookCard language={language} onClick={onAdd} primary />;
  return <section className="my-books" aria-labelledby="shelf-my-heading" data-empty={!entries.length || undefined}>
    {!entries.length ? <>{heading}
        <div className="my-books-invite" lang={language}>
          {mascot && <span className="my-books-mascot" aria-hidden="true">{mascot}</span>}
          <div className="my-books-says">
            <p>{t.invite}</p>
            <button type="button" className="add-book my-books-add add-card-cue" onClick={onAdd}><Camera size={20} strokeWidth={2.6} aria-hidden="true" />{t.add}</button>
          </div>
        </div>
      </>
      : wide ? <>{heading}<div className="book-grid" role="list">
          {add}
          {entries.map((entry, index) => <BookCard key={entry.book.id} entry={entry} index={index + 1} onOpen={onOpen}
            fresh={entry.book.id === highlightId} sizes="(min-width: 75rem) 22rem, 30vw" />)}
        </div></>
      : <BookFeed id="shelf-my-heading" heading={t.shelf} entries={entries} language={language} highlightId={highlightId} onOpen={onOpen} lead={add} />}
  </section>;
}

/** Three large cards, in the book's language: aloud with the cursor, listen to Bookser, read alone. */
export function ReadModeChooser({ book, profileId, from, closeLabel, onClose }: {
  book: Book; profileId: string; from?: HTMLElement; closeLabel: string; onClose: () => void;
}) {
  const [, navigate] = useLocation();
  const t = myBooksCopy[book.language];
  const modes = [["aloud", Mic, t.modeAloud, t.modeAloudHint], ["listen", Ear, t.modeListen, t.modeListenHint],
    ["self", Glasses, t.modeSelf, t.modeSelfHint]] as const;
  return <RoomSheet returnFocus=".my-books-add" title={t.howToRead} onClose={onClose} className="mode-sheet">
    <div className="sheet-toolbar">
      <h2 className="font-display font-extrabold text-xl text-ink dark:text-white" lang={book.language}>{t.howToRead}</h2>
      <CloseButton label={closeLabel} onClick={onClose} />
    </div>
    <p className="mode-sheet-book" lang={book.language}>{book.title}</p>
    <div className="mode-cards" lang={book.language}>
      {modes.map(([id, Icon, label, hint]) => <button key={id} type="button" className="mode-card" data-mode={id} onClick={() => {
        const target = readModePath(book.id, id, profileId);
        onClose();
        if (id === "aloud") expandInto(from?.querySelector<HTMLElement>(".feed-cover, .book-jacket") ?? from, () => navigate(target));
        else navigate(target);
      }}>
        <span className="mode-card-icon" aria-hidden="true"><Icon size={28} strokeWidth={2.4} /></span>
        <span className="mode-card-label">{label}<small>{hint}</small></span>
      </button>)}
    </div>
  </RoomSheet>;
}
