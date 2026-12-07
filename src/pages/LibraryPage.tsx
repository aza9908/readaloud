import { readerIllustrationBand } from "@/lib/ageIllustrations";
import { IllustrationAgeProvider } from "@/components/IllustrationAge";
import { BookserIcon, LanguageMark } from "@/components/BookserIcon";
import { resumeWord } from "@/lib/readingEdition";
import { pageWordOffsets, positionPercent } from "@/lib/readingProgress";
import starterBooks from "@/lib/starterBooks.json";
import { BookJacket, JacketPreview } from "@/components/BookJacket";
import { BookCard, BookFeed, feedLabels, type FeedEntry } from "@/components/BookFeed";
import { ReadingMetrics, AchievementBadge } from "@/components/ReadingMetrics";
import { CloseButton, RoomSheet } from "@/components/RoomControls";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import {
  deleteCustomBook, getAchievements, getBooks, getProfile, getSessions,
} from "@/lib/firestore";
import { badgeById } from "@/lib/achievements";
import {
  LANGUAGES, type Achievement, type Book, type ChildProfile, type Language, type ReadingSession,
} from "@/lib/types";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LibraryDock } from "@/components/LibraryDock";
import { ShyraqSays } from "@/components/ShyraqSays";
import { ShyraqTalk } from "@/components/ShyraqTalk";
import { useGuideVoice } from "@/hooks/useGuideVoice";
import { phraseRecordingAvailable } from "@/hooks/useRecordedPhrase";
import { SPEECH_SERVICE_ENABLED } from "@/lib/speechService";
import { talkLines } from "@/lib/talkSession";
import { VoiceCapture } from "@/lib/voiceCapture";
import { OwnTaleDialog } from "@/components/OwnTaleDialog";
import { ParentGate } from "@/components/ParentGate";
import { useParentAccess } from "@/components/ParentAccess";
import { useToast } from "@/components/Toast";
import { ChevronLeft, Plus, Sparkles, Trash2, Trophy, Download, Shirt, Gift, Layers, LockKeyhole, FlaskConical, Compass, Gamepad2, BookOpen, Coins, Mic } from "lucide-react";
import { BookGuideDialog } from "@/components/BookGuideDialog";
import { RewardsPanel } from "@/components/RewardsPanel";
import { AvatarShop } from "@/components/AvatarShop";
import { RewardsStore } from "@/components/RewardsStore";
import { Leaderboard } from "@/components/Leaderboard";
import { CardCollection } from "@/components/CardCollection";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { StreakBadge } from "@/components/StreakBadge";
import {
  bandForBook, fitFor, pickBlockReason, PICK_BLOCK_MESSAGE,
} from "@/lib/readingLevel";
import { installStarterLibrary, STARTER_COUNT } from "@/lib/starterLibrary";
import { GuideSettingsButton, useGuidePreferences } from "@/components/GuidePreferences";
import { SpokenCaption } from "@/components/SpokenCaption";
import { useIdleNudge, useSpokenLine } from "@/hooks/useSpokenLine";
import { localDay, missionActive, missionCardIndex, readFirstRun } from "@/lib/firstRun";
import { idleLine } from "@/lib/shyraqLines";
import { topicForBook, type ShelfTopic } from "@/lib/shelfTopics";
import { arrangeByAge } from "@/lib/shelfAges";
import { useIsWideScreen } from "@/hooks/useIsWideScreen";

const shelfTopics = [
  { id: "science", label: "Наука", icon: FlaskConical },
  { id: "adventure", label: "Приключения", icon: Compass },
  { id: "games", label: "Книги-игры", icon: Gamepad2 },
  { id: "tales", label: "Сказки", icon: BookOpen },
] as const;

function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  return m > 0 ? `${m} мин ${s % 60} сек` : `${s} сек`;
}

export default function LibraryPage() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const search = useSearch();
  const toast = useToast();
  const profileId = new URLSearchParams(search).get("profile") ?? "";

  const [profile, setProfile] = useState<ChildProfile | null>(null);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  const [language, setLanguage] = useState<Language>("ru");
  const [books, setBooks] = useState<Book[] | null>(null);
  const [booksUnavailable, setBooksUnavailable] = useState(false);
  const [sessions, setSessions] = useState<ReadingSession[]>([]);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [showProgress, setShowProgress] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  // Adding a book is a parent action: the parent code comes first unless it was just entered.
  const [uploadGate, setUploadGate] = useState(false);
  const parent = useParentAccess();
  const startUpload = () => parent.unlocked ? setShowUpload(true) : setUploadGate(true);
  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);
  /** Book just added via the guide — pulled to the top and highlighted. */
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [showShop, setShowShop] = useState(false);
  const [showRewards, setShowRewards] = useState(false);
  const [showRating, setShowRating] = useState(false);
  const [showCards, setShowCards] = useState(false);
  const [topic, setTopic] = useState<ShelfTopic | "all">("all");
  /** Books two or more age bands away are hidden until the reader asks for every age. */
  const [allAges, setAllAges] = useState(false);
  /** Speech to speech with Shyraq, in the shelf language; the microphone is created inside the tap. */
  const [talk, setTalk] = useState<{ capture: VoiceCapture | null } | null>(null);
  const guideVoice = useGuideVoice();
  const { activate: activateVoice, speak, prepare, stop: stopVoice, subscribeVoiceLevel, playing: voicePlaying } = guideVoice;
  const guide = useGuidePreferences();
  /** First run: the mission card, and what Shyraq says by himself after a quiet moment. */
  const firstRun = useMemo(() => { try { return readFirstRun(localStorage, profileId); } catch { return null; } }, [profileId]);
  const idle = useSpokenLine(guideVoice);
  const playingRef = useRef(false);
  playingRef.current = voicePlaying;
  const canTalk = SPEECH_SERVICE_ENABLED && !!user && phraseRecordingAvailable();
  /** Parent-only list of the family's own books (delete lives here, not on a card). */
  const [showOwn, setShowOwn] = useState(false);
  const wide = useIsWideScreen();

  /**
   * Only the latest request may fill the shelf. The shelf language changes right after the profile
   * loads (ru → the child's language), and an earlier request that finishes later must not put the
   * previous language's books back.
   */
  const latestLoad = useRef(0);
  const reload = useCallback(async () => {
    if (!user) return;
    const request = ++latestLoad.current;
    setBooksUnavailable(false);
    try {
      const next = await getBooks(user.uid, language);
      if (request !== latestLoad.current) return;
      setBooks(next);
      return next;
    } catch {
      if (request === latestLoad.current && !document.hidden) setBooksUnavailable(true);
    }
  }, [user, language]);

  useEffect(() => {
    if (!user || !profileId) return;
    let active = true;
    setProfileUnavailable(false);
    void getProfile(user.uid, profileId).then((p) => {
      if (!active) return;
      setProfile(p);
      setProfileUnavailable(!p);
      if (p) setLanguage(p.defaultLanguage);
      setTopic("all");
    }).catch(() => { if (active && !document.hidden) setProfileUnavailable(true); });
    return () => { active = false; };
  }, [user, profileId]);

  useEffect(() => { setBooks(null); void reload(); }, [reload]);

  // Books can be added from the guide or another tab; refresh on return.
  useEffect(() => {
    const onFocus = () => { if (!document.hidden) void reload(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [reload]);

  useEffect(() => {
    if (!user || !profileId) return;
    void getSessions(user.uid, profileId).then(setSessions).catch(() => {});
    void getAchievements(user.uid, profileId).then(setAchievements).catch(() => {});
  }, [user, profileId, showProgress]);

  const progressByBook = useMemo(() => {
    const map = new Map<string, { completed: boolean; open?: ReadingSession }>();
    for (const s of sessions) {
      const cur = map.get(s.bookId) ?? { completed: false };
      if (s.completed) cur.completed = true;
      else if (!cur.open || s.updatedAt > cur.open.updatedAt) cur.open = s;
      map.set(s.bookId, cur);
    }
    return map;
  }, [sessions]);

  const completedSessions = sessions.filter((s) => s.completed);

  /**
   * Книги, обогащённые возрастной категорией и признаком блокировки.
   * Категория считается из текста, потому что поля ageMin/ageMax в старых
   * книгах захардкожены и не отражают реальную сложность.
   */
  const decorated = useMemo(() => {
    if (!books || !profile) return null;
    return books.map((book) => {
      const band = bandForBook(book);
      return {
        book,
        band,
        fit: fitFor(Math.min(profile.age, 12), band),
        block: pickBlockReason(Math.min(profile.age, 12), band, profile.lastBookFit),
        topic: topicForBook(book),
      };
    });
  }, [books, profile]);

  const shelfBooks = useMemo(() => {
    if (!decorated || !profile) return null;
    const selected = topic === "all" ? decorated : decorated.filter(entry => entry.topic === topic);
    // Bookmarks and a family's own uploads stay reachable when a reader's age changes.
    const arranged = arrangeByAge(selected.map(entry => ({ ...entry,
      pinned: entry.book.isCustom || !!progressByBook.get(entry.book.id)?.open, teen: entry.book.ageMin >= 13 })), profile.age, allAges);
    const priority = (id: string) => progressByBook.get(id)?.open ? 0 : 1;
    const own = arranged.own.sort((a, b) => priority(a.book.id) - priority(b.book.id) || arranged.distance(a.band) - arranged.distance(b.band));
    return { own, others: arranged.others, hidden: arranged.hidden };
  }, [decorated, profile, topic, progressByBook, allAges]);
  /**
   * Лента полок. «Моя полка» идёт первой и держит книги, которые ребёнок уже начал
   * (и только что добавленную), остальные расходятся по темам. Каждая книга встречается
   * на экране один раз, поэтому data-book-id остаётся уникальным.
   */
  const visible = shelfBooks?.own ?? null;
  const shelves = useMemo(() => {
    if (!visible || !shelfBooks) return null;
    const t = feedLabels[language] ?? feedLabels.ru;
    const toEntry = ({ book, band, fit, block }: NonNullable<typeof visible>[number]): FeedEntry => {
      const progress = progressByBook.get(book.id);
      const percent = progress?.open
        ? positionPercent(pageWordOffsets(book.pages), progress.open.currentPage, resumeWord(book, progress.open)) : 0;
      return { book, band, fit, block, progress, percent };
    };
    const entries: FeedEntry[] = visible.map(toEntry);
    const otherAges = shelfBooks.others.length
      ? [{ id: "other-ages", heading: t.otherAges, entries: shelfBooks.others.map(toEntry) }] : [];
    const missionAt = missionCardIndex(entries.map(entry => entry.book.id), firstRun);
    if (missionAt >= 0) {
      entries[missionAt] = { ...entries[missionAt], mission: true };
      entries.unshift(...entries.splice(missionAt, 1));
    }
    if (highlightId) entries.sort((a, b) => a.book.id === highlightId ? -1 : b.book.id === highlightId ? 1 : 0);
    const topicName = (id: ShelfTopic) => t[id];
    if (topic !== "all") return [{ id: topic, heading: topicName(topic), entries }, ...otherAges];
    const mine = entries.filter(entry => entry.mission || entry.progress?.open || entry.book.id === highlightId);
    const rest = entries.filter(entry => !mine.includes(entry));
    const order: ShelfTopic[] = ["tales", "adventure", "science", "games"];
    return [
      ...(mine.length ? [{ id: "mine", heading: t.shelf, entries: mine }] : []),
      ...order.map(id => ({ id, heading: topicName(id), entries: rest.filter(entry => topicForBook(entry.book) === id) }))
        .filter(shelf => shelf.entries.length > 0),
      ...otherAges,
    ];
  }, [visible, shelfBooks, progressByBook, highlightId, topic, language, firstRun]);
  // Idle Shyraq: once per visit, after a quiet stretch, one line that fits this shelf.
  useIdleNudge(!!profile && !!shelves && !talk, () => playingRef.current, () => {
    if (!profile) return;
    const yesterday = localDay(new Date(Date.now() - 86400000));
    const streakAlive = profile.lastReadDay === localDay() || profile.lastReadDay === yesterday;
    const entries = shelves?.flatMap(shelf => shelf.entries) ?? [];
    const line = idleLine({
      screen: "library", mission: missionActive(firstRun), streak: streakAlive ? profile.streak ?? 0 : 0,
      resumeTitle: entries.find(entry => entry.progress?.open)?.book.title,
      suggestTitle: entries.find(entry => !entry.block)?.book.title,
    }, language);
    void idle.say(line, language, guide.spoken);
  });
  const ownBooks = (books ?? []).filter(book => book.isCustom);
  /** Built-in books fill every shelf now, so the starter stories get their own offer until installed. */
  const hasStarters = ownBooks.some(book => (book as Book & { starterTag?: string }).starterTag);
  const avgWpm = profile && profile.totalMs > 3000
    ? Math.round(profile.totalWords / (profile.totalMs / 60000)) : 0;

  if (profileUnavailable) return <main className="world-shell">
    <p role="alert">Не удалось открыть профиль.</p>
    <button className="bar-link" onClick={() => navigate("/profiles")}>К читателям</button>
  </main>;
  if (!user || !profile) {
    return <div className="min-h-dvh grid place-items-center text-ink-faint">Загрузка…</div>;
  }

  const addStarter = async () => {
    if (!user || installing) return;
    setInstalling(true);
    try {
      const n = await installStarterLibrary(user.uid);
      toast({ icon: "📚", title: "Библиотека загружена!", description: `Добавлено ${n} сказок` });
      reload();
    } catch {
      toast({ icon: "⚠️", title: "Не удалось загрузить", description: "Проверьте соединение и попробуйте снова" });
    } finally {
      setInstalling(false);
    }
  };

  const handleDelete = async (book: Book) => {
    if (!confirm(`Удалить «${book.title}»?`)) return;
    await deleteCustomBook(book.id);
    toast({ icon: "🗑️", title: "Книга удалена" });
    reload();
  };

  const openBook = ({ book, block }: FeedEntry) => {
    if (block) {
      toast({ icon: "📘", title: "Сначала книга по возрасту", description: PICK_BLOCK_MESSAGE[block].ru });
      return;
    }
    navigate(`/read/${book.id}?profile=${profile.id}`);
  };

  return (
    <IllustrationAgeProvider value={readerIllustrationBand(profile.age)}>
    <main className="world-shell library-shell">
      <header className="world-bar library-bar">
        <button className="bar-link library-back" onClick={() => navigate("/profiles")}><ChevronLeft size={17} aria-hidden="true" /><span>Читатели</span></button>
        <div className="library-reader"><ProfileAvatar profileId={profile.id} value={profile.avatar} size={34} /><span>{profile.name}</span></div>
        <div className="bar-actions">
          <StreakBadge streak={profile.streak ?? 0} lastReadDay={profile.lastReadDay} />
          <GuideSettingsButton />
          <ThemeToggle />
        </div>
      </header>

      <ShyraqSays id="library-title" title="Что будем читать?" voice={{ subscribeVoiceLevel, playing: voicePlaying }}>
        {idle.line && <SpokenCaption ref={idle.caption} line={idle.line} className="shyraq-idle" />}
        <dl className="shelf-stats">
          <div><dt>Прочитано книг</dt><dd><BookOpen size={18} aria-hidden="true" />{profile.booksCompleted ?? 0}</dd></div>
          <div data-stat="coins"><dt>Монет</dt><dd><Coins size={18} aria-hidden="true" />{(profile.coins ?? 0).toLocaleString("ru")}</dd></div>
        </dl>
        {canTalk && <button type="button" className="world-secondary library-talk"
          onClick={() => { activateVoice(); setTalk({ capture: VoiceCapture.begin() }); }}>
          <Mic size={20} aria-hidden="true" />{talkLines.ru.title}
        </button>}
      </ShyraqSays>
      {talk && <ShyraqTalk language={language} capture={talk.capture} profileId={profileId}
        voice={{ activate: activateVoice, speak, prepare, stop: stopVoice, subscribeVoiceLevel }}
        close={() => { stopVoice(); setTalk(null); }} />}

      <section className="library-shelf" aria-labelledby="bookshelf">
        <div className="collection-heading">
          <h2 id="bookshelf" tabIndex={-1} className="sr-only">Книжная полка</h2>
          <LibraryDock onProgress={() => setShowProgress(true)} activities={[
            { label: "Рейтинг", icon: Trophy, open: () => setShowRating(true) },
            { label: "Хотелки", icon: Gift, open: () => setShowRewards(true) },
            { label: "Герои", icon: Shirt, open: () => setShowShop(true) },
            { label: "Карточки", icon: Layers, open: () => setShowCards(true) },
            { label: "Отчёт для родителя", icon: LockKeyhole, open: () => navigate("/dashboard?profile="+encodeURIComponent(profile.id)) },
          ]} />
        </div>
          <div className="shelf-filter language-choices" role="group" aria-label="Язык книг">
            {LANGUAGES.map((l) => (
              <button key={l.value} type="button" lang={l.value} aria-pressed={language === l.value} onClick={() => setLanguage(l.value)}>
                {l.label}
              </button>
            ))}
          </div>

          <div className="shelf-topics" role="group" aria-label="Темы книг">
            <button type="button" aria-pressed={topic === "all"} onClick={() => setTopic("all")}>Моя полка</button>
            {shelfTopics.map(({ id, label, icon: Icon }) => <button key={id} type="button" data-topic={id}
              aria-pressed={topic === id} onClick={() => setTopic(id)}><Icon size={19} aria-hidden="true" />{label}</button>)}
          </div>

          <div className="shelf-books" data-layout={wide ? "grid" : "feed"}>
            {booksUnavailable && <div className="card p-5" role="status">
              Не удалось загрузить книги. <button className="bar-link underline" onClick={() => void reload()}>Повторить</button>
            </div>}
            {books === null && !booksUnavailable && (
              <div className="book-feed" aria-hidden="true">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="feed-card book-tile feed-card-placeholder animate-pulse">
                    <div className="feed-cover" />
                    <div className="shelf-caption">
                      <div className="h-6 w-2/3 rounded bg-black/5 dark:bg-white/5" />
                      <div className="h-4 w-1/2 rounded bg-black/5 dark:bg-white/5" />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {books && books.length > 0 && visible && visible.length === 0 && !shelfBooks?.others.length && (
              <div className="card p-8 text-center col-span-full space-y-4">
                <JacketPreview books={books} />
                <div>
                  <p className="font-display font-bold text-lg text-ink dark:text-white">
                    На эту тему пока нет книг на выбранном языке
                  </p>
                  <p className="text-sm text-ink-faint mt-1">
                    Выбери другую тему или подбери книгу для {profile.name}.
                  </p>
                </div>
                <div className="flex flex-col gap-2 min-[26rem]:flex-row">
                  <button className="btn-ghost flex-1" onClick={() => setTopic("all")}>
                    К моей полке
                  </button>
                  <button className="btn-primary flex-1" onClick={() => setShowGuide(true)}>
                    Подобрать книгу
                  </button>
                </div>
              </div>
            )}

            {books?.length === 0 && (
              <div className="card p-8 text-center col-span-full space-y-4">
                <JacketPreview books={starterBooks.filter(book => book.language === language).map(({ title, coverEmoji }) => ({ title, coverEmoji, language }))} />
                <div>
                  <p className="font-display font-bold text-lg text-ink dark:text-white">Здесь пока пусто</p>
                  <p className="text-sm text-ink-faint mt-1">
                    Загрузи {STARTER_COUNT} готовых сказок на русском, казахском и английском
                  </p>
                </div>
                <button
                  className="btn-primary w-full"
                  disabled={installing}
                  onClick={() => void addStarter()}
                >
                  {installing ? "Загружаю…" : <><Download className="w-5 h-5 inline -mt-0.5 mr-1.5" strokeWidth={2.4} />Загрузить {STARTER_COUNT} сказок</>}
                </button>
                <p className="text-xs text-ink-faint">или добавь свою книгу кнопкой ниже</p>
              </div>
            )}
            {shelves?.map(shelf => wide
              ? <section key={shelf.id} className="book-feed-section" aria-labelledby={`shelf-${shelf.id}`}>
                  <h3 id={`shelf-${shelf.id}`} className="book-feed-heading">{shelf.heading}</h3>
                  <div className="book-grid" role="list">
                    {shelf.entries.map((entry, index) => <BookCard key={entry.book.id} entry={entry} index={index} onOpen={openBook}
                      fresh={entry.book.id === highlightId} sizes="(min-width: 75rem) 22rem, 30vw" />)}
                  </div>
                </section>
              : <BookFeed key={shelf.id} id={`shelf-${shelf.id}`} heading={shelf.heading} entries={shelf.entries}
                  language={language} highlightId={highlightId} onOpen={openBook} />)}
            {books && books.length > 0 && !hasStarters && <div className="card p-5 text-center col-span-full space-y-3 starter-offer">
              <JacketPreview books={starterBooks.filter(book => book.language === language).map(({ title, coverEmoji }) => ({ title, coverEmoji, language }))} />
              <p className="font-display font-bold text-ink dark:text-white">Ещё {STARTER_COUNT} сказок от Bookser на трёх языках</p>
              <button className="btn-primary w-full" disabled={installing} onClick={() => void addStarter()}>
                {installing ? "Загружаю…" : <><Download className="w-5 h-5 inline -mt-0.5 mr-1.5" strokeWidth={2.4} />Загрузить {STARTER_COUNT} сказок</>}
              </button>
            </div>}
            {shelfBooks && (shelfBooks.hidden > 0 || allAges) && <button type="button" className="bar-link all-ages"
              aria-pressed={allAges} onClick={() => setAllAges(value => !value)}>
              {allAges ? (feedLabels[language] ?? feedLabels.ru).fewerAges : (feedLabels[language] ?? feedLabels.ru).allAges(shelfBooks.hidden)}
            </button>}
          </div>

          <div className="shelf-more">
            <button className="btn-ghost shelf-guide" onClick={() => setShowGuide(true)}><Sparkles size={20} aria-hidden="true" />Подобрать книгу</button>
            <button className="btn-ghost add-book" onClick={startUpload}><Plus size={20} strokeWidth={2.6} aria-hidden="true" />Добавить свою книгу</button>
            {ownBooks.length > 0 && <button className="bar-link own-books" onClick={() => setShowOwn(true)}><LockKeyhole size={17} aria-hidden="true" />Свои книги: управление</button>}
          </div>
      </section>

      <CardCollection
        open={showCards}
        owned={profile.cards ?? []}
        language={language}
        onClose={() => setShowCards(false)}
      />

      <Leaderboard
        open={showRating}
        currentProfileId={profile.id}
        onClose={() => setShowRating(false)}
      />

      <RewardsStore
        open={showRewards}
        uid={user.uid}
        profile={profile}
        onClose={() => setShowRewards(false)}
      />

      <AvatarShop
        open={showShop}
        uid={user.uid}
        profile={profile}
        language={language}
        onClose={() => setShowShop(false)}
        onChanged={(avatar, purchase) => setProfile(current => {
          if (!current) return current;
          if (!purchase) return { ...current, avatar };
          const unlockedAvatars = Array.from(new Set([...(current.unlockedAvatars ?? []), purchase.id]));
          return { ...current, avatar, coins: purchase.coins, unlockedAvatars };
        })}
      />

      {uploadGate && <ParentGate purpose="upload" onUnlocked={() => { setUploadGate(false); setShowUpload(true); }} onCancel={() => setUploadGate(false)} />}
      <OwnTaleDialog uid={user.uid} open={showUpload} onClose={() => setShowUpload(false)} onCreated={reload} />

      {showGuide && (
        <BookGuideDialog
          open
          uid={user.uid}
          books={books ?? []}
          profile={profile}
          language={language}
          readIds={completedSessions.map((s) => s.bookId)}
          readTitles={completedSessions.map((s) => s.bookTitle)}
          onClose={() => setShowGuide(false)}
          onPick={(bookId) => {
            setShowGuide(false);
            navigate(`/read/${bookId}?profile=${profile.id}`);
          }}
          onBookAdded={async (bookId, bookLanguage) => {
            // Stay in the library so the child actually sees the new book
            // appear, instead of being thrown straight into the reader.
            setShowGuide(false);
            setTopic("all");
            if (bookLanguage !== language) {
              setLanguage(bookLanguage); // triggers reload via the effect
            } else {
              await reload();
            }
            setHighlightId(bookId);
            toast({ icon: "📚", title: "Книга добавлена в библиотеку" });
            // Bring it into view once the list has painted.
            requestAnimationFrame(() => {
              document
                .querySelector(`[data-book-id="${bookId}"]`)
                ?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
            });
            window.setTimeout(() => setHighlightId(null), 6000);
          }}
        />
      )}

      {showOwn && (
        <RoomSheet returnFocus=".own-books" title="Свои книги" onClose={() => setShowOwn(false)} className="own-books-sheet space-y-4">
          <div className="sheet-toolbar">
            <h2 className="font-display font-extrabold text-xl text-ink dark:text-white">Свои книги</h2>
            <CloseButton onClick={() => setShowOwn(false)} />
          </div>
          <p className="text-sm text-ink-faint">Для родителей. Удалённую книгу вернуть нельзя.</p>
          <ul className="own-books-list">
            {ownBooks.map(book => <li key={book.id}>
              <BookJacket book={book} sizes="56px" />
              <span className="own-book-title">{book.title}<small>{book.totalWords} слов · {book.pages.length} стр.</small></span>
              <button className="book-delete" onClick={() => void handleDelete(book)} aria-label="Удалить"><Trash2 size={20} strokeWidth={2.2} aria-hidden="true" /></button>
            </li>)}
          </ul>
        </RoomSheet>
      )}

      {showProgress && (
        <RoomSheet returnFocus=".dock-progress" title="Мои успехи" onClose={() => setShowProgress(false)} className="progress-sheet space-y-5">
            <div className="sheet-toolbar">
              <div className="flex items-center gap-2">
                <ProfileAvatar profileId={profile.id} value={profile.avatar} size={38} />
                <div>
                  <h2 className="font-display font-extrabold text-xl text-ink dark:text-white leading-none">Мои успехи</h2>
                  <p className="text-sm text-ink-faint">{profile.name}</p>
                </div>
              </div>
              <CloseButton onClick={() => setShowProgress(false)} />
            </div>

            <ReadingMetrics books={profile.booksCompleted} time={fmtDuration(profile.totalMs)} pace={avgWpm} coins={profile.coins ?? 0} />

            <RewardsPanel language={language} coins={profile.coins ?? 0} />

            <div>
              <p className="font-display font-bold text-ink dark:text-white mb-2">Книги по языкам</p>
              <div className="grid grid-cols-3 gap-3 text-center">
                {LANGUAGES.map((l) => (
                  <div key={l.value} className="rounded-2xl bg-black/[0.03] dark:bg-white/5 p-3">
                    <p className="text-xl"><LanguageMark language={l.value} /></p>
                    <p className="font-display font-extrabold text-lg text-ink dark:text-white">{profile.byLanguage?.[l.value]?.books ?? 0}</p>
                    <p className="text-xs text-ink-faint">{l.label}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <p className="font-display font-bold text-ink dark:text-white mb-2"><BookserIcon value="cup" line size={17} /> Награды</p>
              {achievements.length === 0
                ? <p className="text-sm text-ink-faint">Пока нет наград. Начни читать!</p>
                : (
                  <div className="grid sm:grid-cols-2 gap-2">
                    {achievements.sort((a, b) => b.earnedAt - a.earnedAt).map((a) => {
                      const def = badgeById(a.id); if (!def) return null;
                      return <AchievementBadge key={a.id} badge={def} />;
                    })}
                  </div>
                )}
            </div>

            {completedSessions.length > 0 && (
              <div>
                <p className="font-display font-bold text-ink dark:text-white mb-2"><BookserIcon value="book" line size={17} /> Прочитано</p>
                <div className="space-y-2">
                  {completedSessions.map((s) => (
                    <div key={s.id} className="rounded-2xl border border-black/5 dark:border-white/5 p-3 flex items-center justify-between">
                      <div>
                        <p className="font-bold text-sm text-ink dark:text-white">
                          <LanguageMark language={s.language} announce /> {s.bookTitle}
                        </p>
                        <p className="text-xs text-ink-faint">{s.wordsRead} слов · {fmtDuration(s.durationMs)}</p>
                      </div>
                      <BookserIcon value="star" size={25} />
                    </div>
                  ))}
                </div>
              </div>
            )}
        </RoomSheet>
      )}
    </main>
    </IllustrationAgeProvider>
  );
}
