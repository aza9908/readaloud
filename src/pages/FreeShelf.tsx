import { useLocation } from "wouter";
import { useState } from "react";
import { CLASS_ENTRY } from "@/lib/classEntry";
import { LOCAL_DATA } from "@/lib/localData";
import { useAuth } from "@/hooks/useAuth";
import type { ChildProfile, Language } from "@/lib/types";
import { SkinPractice } from "@/shyrak/SkinPractice";
import { BookOpen, ChevronLeft, ChevronRight, LockKeyhole, Mic } from "lucide-react";
import { BookserWordmark } from "@/components/ReadingWorld";
import { GuideSettingsButton, useGuidePreferences } from "@/components/GuidePreferences";
import { ThemeToggle } from "@/components/ThemeToggle";
import { FREE_BOOK_IDS, FREE_COPY, freeStoryLink } from "@/lib/freeReading";
import { libraryShelf } from "@/lib/licensedLibrary";
import { LANGUAGES } from "@/lib/types";
import "./FreeShelf.css";

const stories = libraryShelf.filter(book => FREE_BOOK_IDS.includes(book.id));

export default function FreeShelf({ profileId, profile, school = false }: { profileId?: string; profile?: ChildProfile; school?: boolean }) {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const { language } = useGuidePreferences();
  const [filter, setFilter] = useState<Language>(language);
  const c = FREE_COPY[language];
  const reader = profileId ? "?profile=" + encodeURIComponent(profileId) : "";
  const read = (bookId: string, self: boolean) => navigate(school && profileId
    ? "/read/" + bookId + (self ? "/self" : "") + reader + "&class=1"
    : freeStoryLink(bookId, self, profileId));
  const books = school ? libraryShelf.filter(book => book.language === filter)
    : [...stories].sort((a, b) => Number(b.language === language) - Number(a.language === language));
  return <div className="world-shell free-shelf">
    <header className="world-bar">
      <div className="bar-actions">
        <button className="round-control" aria-label={school ? CLASS_ENTRY[language].room : c.profiles}
          onClick={() => navigate(school ? "/classroom" + reader : "/profiles")}>
          <ChevronLeft aria-hidden="true" />
        </button>
        <BookserWordmark />
      </div>
      <div className="bar-actions"><GuideSettingsButton /><ThemeToggle /></div>
    </header>
    <main>
      <h1>{school ? CLASS_ENTRY[language].library : c.title}</h1>
      {school ? <div className="flex flex-wrap gap-1 mb-4">
        {LANGUAGES.map(option => <button key={option.value} lang={option.value} aria-pressed={filter === option.value}
          className={filter === option.value ? "world-primary" : "world-secondary"} onClick={() => setFilter(option.value)}>
          {option.label}
        </button>)}
      </div> : LOCAL_DATA && user && <button className="world-secondary mb-4"
        onClick={() => navigate(user.isAnonymous ? (reader ? "/classroom" + reader : "/profiles?class=1") : "/classroom")}>
        {user.isAnonymous ? CLASS_ENTRY[language].room : CLASS_ENTRY[language].teacher} <ChevronRight size={18} aria-hidden="true" />
      </button>}
      {school && profile && <SkinPractice profile={profile} language={language} shop />}
      <ul className="free-stories">
        {books.map(book => <li key={book.id}>
          <div className="free-cover" aria-hidden="true">
            {book.coverUrl ? <img src={book.coverUrl} loading="lazy" alt="" width="360" height="240" /> : book.coverEmoji}
          </div>
          <div className="free-heading" lang={book.language}>
            <span>{LANGUAGES.find(lang => lang.value === book.language)?.label}</span>
            <h2>{book.title}</h2>
          </div>
          <div className="free-actions">
            <button aria-label={c.aloud + " · " + book.title} onClick={() => read(book.id, false)}>
              <Mic size={17} aria-hidden="true" />{c.aloud}
            </button>
            <button aria-label={c.self + " · " + book.title} onClick={() => read(book.id, true)}>
              <BookOpen size={17} aria-hidden="true" />{c.self}
            </button>
          </div>
        </li>)}
      </ul>
      {!school && profile && <SkinPractice profile={profile} language={language} shop />}
      {!school && <button className="free-more" onClick={() => navigate("/pro" + reader)}>
        <LockKeyhole size={20} aria-hidden="true" />
        <span><strong>{c.parent}</strong>{c.more}</span>
        <ChevronRight size={18} aria-hidden="true" />
      </button>}
    </main>
  </div>;
}
