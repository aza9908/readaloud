/**
 * «Мои книги» as standalone pieces that any shell can mount (the shelf today, another layout
 * later): the add button, the own-books row and the «how shall we read» chooser. They hold no
 * shelf state of their own; the page passes the entries and the callbacks.
 */
import { Camera, Ear, Glasses, Mic } from "lucide-react";
import { useLocation } from "wouter";
import { BookCard, BookFeed, type FeedEntry } from "./BookFeed";
import { CloseButton, RoomSheet } from "./RoomControls";
import { expandInto } from "@/lib/motion";
import { myBooksCopy } from "@/lib/myBooksCopy";
import type { Book, Language } from "@/lib/types";
import { readModePath } from "@/lib/myBooks";
export { isOwnBook, readModePath, starterCopy, type ReadMode } from "@/lib/myBooks";

/** The one big, obvious entry point: photos of the pages or a file. */
export function AddMyBookButton({ language, onClick }: { language: Language; onClick: () => void }) {
  const t = myBooksCopy[language];
  return <button type="button" className="add-book my-books-add" aria-label={t.add} onClick={onClick}>
    <span className="my-books-icon" aria-hidden="true"><Camera size={26} strokeWidth={2.4} /></span>
    <span className="my-books-label">{t.add}<small>{t.addHint}</small></span>
  </button>;
}

/** The row: the family's own books, newest first, with the add button under them. */
export function MyBooksRow({ entries, language, wide, highlightId, onOpen, onAdd }: {
  entries: FeedEntry[]; language: Language; wide: boolean; highlightId?: string | null;
  onOpen: (entry: FeedEntry, from?: HTMLElement) => void; onAdd: () => void;
}) {
  const t = myBooksCopy[language];
  const heading = <h3 id="shelf-my-heading" className="book-feed-heading">{t.shelf}</h3>;
  return <section className="my-books" aria-labelledby="shelf-my-heading">
    {!entries.length ? <>{heading}<p className="my-books-empty">{t.emptyRow}</p></>
      : wide ? <>{heading}<div className="book-grid" role="list">
          {entries.map((entry, index) => <BookCard key={entry.book.id} entry={entry} index={index} onOpen={onOpen} primary={index === 0}
            fresh={entry.book.id === highlightId} sizes="(min-width: 75rem) 22rem, 30vw" />)}
        </div></>
      : <BookFeed id="shelf-my-heading" heading={t.shelf} entries={entries} language={language} highlightId={highlightId} onOpen={onOpen} primary />}
    <AddMyBookButton language={language} onClick={onAdd} />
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
