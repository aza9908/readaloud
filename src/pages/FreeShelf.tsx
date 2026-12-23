import { useLocation } from "wouter";
import { BookOpen, ChevronLeft, ChevronRight, LockKeyhole, Mic } from "lucide-react";
import { BookserWordmark } from "@/components/ReadingWorld";
import { GuideSettingsButton, useGuidePreferences } from "@/components/GuidePreferences";
import { ThemeToggle } from "@/components/ThemeToggle";
import { FREE_BOOK_IDS, FREE_COPY } from "@/lib/freeReading";
import { libraryShelf } from "@/lib/licensedLibrary";
import { LANGUAGES } from "@/lib/types";
import "./FreeShelf.css";

const stories = libraryShelf.filter(book => FREE_BOOK_IDS.includes(book.id));

export default function FreeShelf({ profileId }: { profileId: string }) {
  const [, navigate] = useLocation();
  const { language } = useGuidePreferences();
  const c = FREE_COPY[language];
  const query = "?profile=" + encodeURIComponent(profileId);
  const books = [...stories].sort((a, b) => Number(b.language === language) - Number(a.language === language));
  return <div className="world-shell free-shelf">
    <header className="world-bar">
      <div className="bar-actions">
        <button className="round-control" aria-label={c.profiles} onClick={() => navigate("/profiles")}>
          <ChevronLeft aria-hidden="true" />
        </button>
        <BookserWordmark />
      </div>
      <div className="bar-actions"><GuideSettingsButton /><ThemeToggle /></div>
    </header>
    <main>
      <h1>{c.title}</h1>
      <ul className="free-stories">
        {books.map(book => <li key={book.id}>
          <div className="free-cover" aria-hidden="true">
            {book.coverUrl ? <img src={book.coverUrl} alt="" width="360" height="240" /> : book.coverEmoji}
          </div>
          <div className="free-heading" lang={book.language}>
            <span>{LANGUAGES.find(lang => lang.value === book.language)?.label}</span>
            <h2>{book.title}</h2>
          </div>
          <div className="free-actions">
            <button aria-label={c.aloud + " · " + book.title} onClick={() => navigate("/read/" + book.id + query)}>
              <Mic size={17} aria-hidden="true" />{c.aloud}
            </button>
            <button aria-label={c.self + " · " + book.title} onClick={() => navigate("/read/" + book.id + "/self" + query)}>
              <BookOpen size={17} aria-hidden="true" />{c.self}
            </button>
          </div>
        </li>)}
      </ul>
      <button className="free-more" onClick={() => navigate("/pro" + query)}>
        <LockKeyhole size={20} aria-hidden="true" />
        <span><strong>Bookser Pro</strong>{c.more}</span>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </main>
  </div>;
}
