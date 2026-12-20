import { readingLight } from "@/shyrak/progress";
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
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { useRubberBand } from "@/hooks/useRubberBand";
import { expandInto } from "@/lib/motion";
import {
  deleteCustomBook, renameCustomBook, getAchievements, getProfile, getSessions,
} from "@/lib/firestore";
import { badgeById } from "@/lib/achievements";
import {
  LANGUAGES, type Achievement, type Book, type ChildProfile, type ReadingSession,
} from "@/lib/types";
import { CHILD_NAV, HOME, LIBRARY_COPY, PROGRESS, durationText, unitCount } from "@/lib/childCopy";
import { useShelfBooks } from "@/hooks/useShelfBooks";
import { LibraryDock } from "@/components/LibraryDock";
import { ShyraqSays } from "@/components/ShyraqSays";
import { useShyraqChat } from "@/components/ShyraqChat";
import { useGuideVoice } from "@/hooks/useGuideVoice";
import { OwnTaleDialog } from "@/components/OwnTaleDialog";
import { myBooksCopy } from "@/lib/myBooksCopy";
import { isOwnBook, MyBooksRow, ReadModeChooser, starterCopy } from "@/components/MyBooks";
import { useToast } from "@/components/Toast";
import { PencilLine, Sparkles, Trash2, Trophy, Download, Shirt, Gift, Layers, LockKeyhole, FlaskConical, Compass, Gamepad2, BookOpen, Coins, Mic, ChevronDown, UsersRound } from "lucide-react";
import { BookGuideDialog } from "@/components/BookGuideDialog";
import { RewardsPanel } from "@/components/RewardsPanel";
import { AvatarShop } from "@/components/AvatarShop";
import { RewardsStore } from "@/components/RewardsStore";
import { Leaderboard } from "@/components/Leaderboard";
import { CardCollection } from "@/components/CardCollection";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import {
  bandForBook, fitFor, pickBlockReason, PICK_BLOCK_MESSAGE, readerAge,
} from "@/lib/readingLevel";
import { installStarterLibrary, STARTER_COUNT, starterTalesShown } from "@/lib/starterLibrary";
import { startedCopies } from "@/lib/libraryDedupe";
import { useGuidePreferences } from "@/components/GuidePreferences";
import { ChildBar, ChildSkeleton, ChildTabBar, ReaderUnavailable } from "@/components/ChildShell";
import shyraqFlame from "@/assets/companions/shyraq-flame.webp";
import { shyrakShell } from "@/lib/shell";
import { Bookser } from "@/shyrak/Bookser";
import "@/shyrak/bookser.css";
import { SpokenCaption } from "@/components/SpokenCaption";
import { useIdleNudge, useSpokenLine } from "@/hooks/useSpokenLine";
import { localDay, missionActive, missionCardIndex, readFirstRun } from "@/lib/firstRun";
import { idleLine } from "@/lib/shyraqLines";
import { topicForBook, type ShelfTopic } from "@/lib/shelfTopics";
import { arrangeByAge } from "@/lib/shelfAges";
import { useIsWideScreen } from "@/hooks/useIsWideScreen";

/** The campfire shelf's compact language control: short names, the full name is the button's label. */
const SHORT_LANGUAGE: Record<string, string> = { ru: "Рус", kk: "Қаз", en: "Eng" };

const shelfTopics = [
  { id: "science", icon: FlaskConical },
  { id: "adventure", icon: Compass },
  { id: "games", icon: Gamepad2 },
  { id: "tales", icon: BookOpen },
] as const;


export default function LibraryPage() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const search = useSearch();
  const toast = useToast();
  const profileId = new URLSearchParams(search).get("profile") ?? "";

  const [profile, setProfile] = useState<ChildProfile | null>(null);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  const [sessions, setSessions] = useState<ReadingSession[]>([]);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [showProgress, setShowProgress] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  // A child adds a book by themselves (owner, 2026-12-17); a page the reader finds scary or adult
  // asks for the parent code inside the sheet, swearing is refused.
  const startUpload = () => setShowUpload(true);
  // Secondary screens link here to open the same uploader exactly once.
  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.get("add") !== "1" || !user || !profile || profile.id !== profileId) return;
    params.delete("add");
    setShowUpload(true);
    navigate("/library?" + params.toString(), { replace: true });
  }, [search, user, profile, profileId, navigate]);
  /** An own book asks how to read it: aloud with the cursor, listening to Bookser, or alone. */
  const [modeFor, setModeFor] = useState<{ entry: FeedEntry; from?: HTMLElement } | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);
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
  const guideVoice = useGuideVoice();
  const { subscribeVoiceLevel, playing: voicePlaying } = guideVoice;
  const guide = useGuidePreferences();
  const { language, setLanguage } = guide;
  const { books, unavailable: booksUnavailable, reload } = useShelfBooks(user?.uid, language);
  const c = LIBRARY_COPY[language];
  const nav = CHILD_NAV[language];
  const topics = feedLabels[language];
  const moreTopic = topic === "all" || topic === "tales" ? "" : topic;
  const moreLabel = { ru: "Ещё", en: "More", kk: "Тағы" }[language];
  /** First run: the mission card, and what Shyraq says by himself after a quiet moment. */
  const firstRun = useMemo(() => { try { return readFirstRun(localStorage, profileId); } catch { return null; } }, [profileId]);
  const idle = useSpokenLine(guideVoice);
  const playingRef = useRef(false);
  playingRef.current = voicePlaying;
  /** Talk with Shyraq in the shelf language: hands-free where recording works, the text chat elsewhere. */
  const chat = useShyraqChat({ language, profileId, readingLight: readingLight(profile?.totalWords), voice: guideVoice });
  /** Parent-only list of the family's own books (delete lives here, not on a card). */
  const [showOwn, setShowOwn] = useState(false);
  const wide = useIsWideScreen();

  useEffect(() => {
    if (!user || !profileId) return;
    let active = true;
    setProfileUnavailable(false);
    void getProfile(user.uid, profileId).then((p) => {
      if (!active) return;
      setProfile(p);
      setProfileUnavailable(!p);
      setTopic("all");
    }).catch(() => { if (active && !document.hidden) setProfileUnavailable(true); });
    return () => { active = false; };
  }, [user, profileId]);

  useEffect(() => {
    if (idle.line && idle.line.language !== language) idle.clear();
  }, [idle.clear, idle.line, language]);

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
    let active = true;
    void getSessions(user.uid, profileId).then(rows => { if (active) setSessions(rows); }).catch(() => {});
    void getAchievements(user.uid, profileId).then(rows => { if (active) setAchievements(rows); }).catch(() => {});
    return () => { active = false; };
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
    // One copy per tale (getBooks), and where the child began a folded copy, that copy is shown.
    return startedCopies(books, sessions).map((book) => {
      const band = bandForBook(book);
      return {
        book,
        band,
        fit: fitFor(readerAge(profile.age), band),
        block: pickBlockReason(readerAge(profile.age), band, profile.lastBookFit),
        topic: topicForBook(book),
      };
    });
  }, [books, profile, sessions]);

  const shelfBooks = useMemo(() => {
    if (!decorated || !profile) return null;
    // The family's own books live in their own row («Мои книги»), not among the topics.
    const shared = decorated.filter(entry => !entry.book.isCustom || starterCopy(entry.book));
    const selected = topic === "all" ? shared : shared.filter(entry => entry.topic === topic);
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
    const mine = entries.filter(entry => entry.mission || entry.progress?.open || entry.book.id === highlightId
      || (shyrakShell && entry.progress?.completed));
    const rest = entries.filter(entry => !mine.includes(entry));
    const order: ShelfTopic[] = ["tales", "adventure", "science", "games"];
    return [
      ...(mine.length ? [{ id: "mine", heading: t.shelf, entries: mine }] : []),
      ...order.map(id => ({ id, heading: topicName(id), entries: rest.filter(entry => topicForBook(entry.book) === id) }))
        .filter(shelf => shelf.entries.length > 0),
      ...otherAges,
    ];
  }, [visible, shelfBooks, progressByBook, highlightId, topic, language, firstRun]);
  // Bookser's line for this shelf: the caption beside him in the campfire shell, and what he says after a quiet stretch.
  const shelfLine = (() => {
    if (!profile) return "";
    const yesterday = localDay(new Date(Date.now() - 86400000));
    const streakAlive = profile.lastReadDay === localDay() || profile.lastReadDay === yesterday;
    const entries = shelves?.flatMap(shelf => shelf.entries) ?? [];
    return idleLine({
      screen: "library", mission: missionActive(firstRun), streak: streakAlive ? profile.streak ?? 0 : 0,
      resumeTitle: entries.find(entry => entry.progress?.open)?.book.title,
      suggestTitle: entries.find(entry => !entry.block)?.book.title,
    }, language);
  })();
  // Idle Shyraq: once per visit, after a quiet stretch, one line that fits this shelf.
  useIdleNudge(!!profile && !!shelves && !chat.active, () => playingRef.current, () => {
    if (!profile) return;
    void idle.say(shelfLine, language, guide.spoken, true);
  });
  // A family's own books, including own copies folded behind a shared copy of the same tale.
  const ownBooks = (books ?? []).flatMap(book => [book, ...(book.copies ?? [])]).filter(book => book.isCustom);
  const my = myBooksCopy[language];
  const ownEntries: FeedEntry[] = (decorated ?? []).filter(entry => isOwnBook(entry.book))
    .sort((a, b) => b.book.createdAt - a.book.createdAt)
    .map(({ book, band, fit }) => {
      const progress = progressByBook.get(book.id);
      const percent = progress?.open ? positionPercent(pageWordOffsets(book.pages), progress.open.currentPage, resumeWord(book, progress.open)) : 0;
      // Own books are never blocked: a child chose them on purpose.
      return { book, band, fit, block: null, progress, percent };
    });
  // A book saved from «Добавить свою книгу» opens its «Как будем читать?» chooser as soon as the shelf has it.
  useEffect(() => {
    if (!justAdded) return;
    const entry = ownEntries.find(candidate => candidate.book.id === justAdded);
    if (entry) { setJustAdded(null); setModeFor({ entry }); }
  });
  /** Built-in books fill every shelf now, so the starter stories get their own offer until installed. */
  const hasStarters = ownBooks.some(book => (book as Book & { starterTag?: string }).starterTag) || starterTalesShown(books ?? [], language);
  const avgWpm = profile && profile.totalMs > 3000
    ? Math.round(profile.totalWords / (profile.totalMs / 60000)) : 0;

  // The topic chips stretch past their first and last chip like the book feed.
  const topicsRow = useRef<HTMLDivElement>(null);
  useRubberBand(topicsRow, [!!user && !!profile]);

  if (profileUnavailable) return <ReaderUnavailable />;
  if (!user || !profile || profile.id !== profileId) return <ChildSkeleton cards={2} />;

  const addStarter = async () => {
    if (!user || installing) return;
    setInstalling(true);
    try {
      const n = await installStarterLibrary(user.uid);
      toast({ icon: "📚", title: c.loaded, description: c.addedCount(n) });
      reload();
    } catch {
      toast({ icon: "⚠️", title: c.failed, description: c.connection });
    } finally {
      setInstalling(false);
    }
  };

  const handleRename = async (book: Book) => {
    const title = prompt(my.renameLabel, book.title)?.trim();
    if (!title || title === book.title) return;
    try {
      await renameCustomBook(book.id, title);
      toast({ icon: "✏️", title: my.renamed });
      reload();
    } catch {
      toast({ icon: "⚠️", title: c.failed, description: c.connection });
    }
  };

  const handleDelete = async (book: Book) => {
    if (!confirm(my.confirmDelete(book.title))) return;
    await deleteCustomBook(book.id);
    toast({ icon: "🗑️", title: c.removed });
    reload();
  };

  const openBook = (entry: FeedEntry, from?: HTMLElement) => {
    const { book, block } = entry;
    if (isOwnBook(book)) { setModeFor({ entry, from }); return; }
    if (block) {
      toast({ icon: "📘", title: c.chooseAge, description: PICK_BLOCK_MESSAGE[block][language] });
      return;
    }
    // The tapped cover grows into the book that opens.
    expandInto(from?.querySelector<HTMLElement>(".feed-cover, .book-jacket") ?? from, () => navigate(`/read/${book.id}?profile=${profile.id}`));
  };

  return (
    <IllustrationAgeProvider value={readerIllustrationBand(profile.age)}>
    <main className="world-shell library-shell child-shell" lang={language}>
      <ChildBar profile={profile} />

      {shyrakShell
        ? <div className="sh-shelf-head">
          {/* The full suggestion gets its own row on narrow screens. */}
          <span className="sh-shelf-mascot"><Bookser mood="hello" subscribeVoiceLevel={subscribeVoiceLevel} playing={voicePlaying} /></span>
          <div className="sh-shelf-titles">
            <h1 id="library-title">{nav.choose}</h1>
            {idle.line?.language === language ? <SpokenCaption ref={idle.caption} line={idle.line} className="sh-shelf-line" />
              : shelfLine && <p className="sh-shelf-line">{shelfLine}</p>}
          </div>
          <button type="button" className="sh-shelf-talk library-talk shyraq-chat-trigger" aria-label={chat.label} title={chat.label} onClick={chat.open}>
            <Mic size={24} strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>
        : <ShyraqSays id="library-title" title={nav.choose} voice={{ subscribeVoiceLevel, playing: voicePlaying }} talk={chat}
          action={<button type="button" className="talk-pill library-talk shyraq-chat-trigger" onClick={chat.open}>
            <Mic size={20} aria-hidden="true" />{chat.label}
          </button>}>
          {idle.line?.language === language && <SpokenCaption ref={idle.caption} line={idle.line} className="shyraq-idle" />}
          <dl className="shelf-stats">
            <div><dt>{PROGRESS[language].books}</dt><dd><BookOpen size={18} aria-hidden="true" />{profile.booksCompleted ?? 0}</dd></div>
            <div data-stat="coins"><dt>{HOME[language].coins}</dt><dd><Coins size={18} aria-hidden="true" />{(profile.coins ?? 0).toLocaleString(language)}</dd></div>
          </dl>
        </ShyraqSays>}
      {chat.sheet}

      <section className="library-shelf" aria-labelledby="shelf-heading">
        <div className="library-tools">
          <LibraryDock compact={shyrakShell} onProgress={() => setShowProgress(true)} activities={[
            { label: { ru: "Арена чтения", kk: "Оқу сайысы", en: "Reading arena" }[language], icon: UsersRound,
              open: () => navigate("/arena?profile=" + encodeURIComponent(profile.id)) },
            { label: nav.ranking, icon: Trophy, open: () => setShowRating(true) },
            { label: nav.wishlist, icon: Gift, open: () => setShowRewards(true) },
            { label: nav.heroes, icon: Shirt, open: () => setShowShop(true) },
            { label: nav.cards, icon: Layers, open: () => setShowCards(true) },
            { label: nav.report, icon: LockKeyhole, open: () => navigate("/dashboard?profile="+encodeURIComponent(profile.id)) },
          ]} />
          <div className="shelf-filter language-choices" role="group" aria-label={nav.language}>
            {LANGUAGES.map((l) => (
              <button key={l.value} type="button" lang={l.value} aria-pressed={language === l.value} onClick={() => setLanguage(l.value)}
                aria-label={shyrakShell ? l.label : undefined} title={shyrakShell ? l.label : undefined}>
                {shyrakShell ? SHORT_LANGUAGE[l.value] : l.label}
              </button>
            ))}
          </div>
        </div>

          {shyrakShell ? <div className="sh-shelf-switch" role="group" aria-label={nav.topics}>
            <button type="button" aria-pressed={topic === "all"} onClick={() => setTopic("all")}>{topics.shelf}</button>
            <button type="button" aria-pressed={topic === "tales"} onClick={() => setTopic("tales")}>{topics.tales}</button>
            <label className="sh-topic-picker" data-filtered={moreTopic ? true : undefined}>
              <span aria-hidden="true">{moreLabel}</span>
              <ChevronDown size={18} strokeWidth={2.4} aria-hidden="true" />
              <select aria-label={moreLabel + " · " + nav.topics} value={moreTopic} onChange={event => setTopic(event.target.value as ShelfTopic)}>
                <option disabled value="">{moreLabel}</option>
                {shelfTopics.filter(({ id }) => id !== "tales").map(({ id }) => <option key={id} value={id}>{topics[id]}</option>)}
              </select>
            </label>
          </div> : <div className="shelf-topics" lang={language} role="group" aria-label={nav.topics} ref={topicsRow}>
            <button type="button" aria-pressed={topic === "all"} onClick={() => setTopic("all")}>{topics.shelf}</button>
            {shelfTopics.map(({ id, icon: Icon }) => <button key={id} type="button" data-topic={id}
              aria-pressed={topic === id} onClick={() => setTopic(id)}><Icon size={19} aria-hidden="true" />{topics[id]}</button>)}
          </div>}

          <h2 id="shelf-heading" className="sr-only">{nav.shelf}</h2>
          <div className="shelf-books" id="bookshelf" role="group" aria-labelledby="shelf-heading" tabIndex={-1} data-layout={wide ? "grid" : "feed"}>
            {booksUnavailable && <div className="card p-5" role="status">
              {c.loadError} <button className="bar-link underline" onClick={() => void reload()}>{c.retry}</button>
            </div>}
            {books === null && !booksUnavailable && (
              <div className="book-feed" aria-hidden="true">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="feed-card book-tile feed-card-placeholder">
                    <div className="feed-cover skeleton" />
                    <div className="shelf-caption">
                      <span className="skeleton skeleton-line" style={{ width: "66%" }} />
                      <span className="skeleton skeleton-line skeleton-line-small" style={{ width: "48%" }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {books && books.length > 0 && visible && visible.length === 0 && !shelfBooks?.others.length && (
              <div className="kid-card empty-state col-span-full">
                {shyrakShell ? <Bookser readingLight={readingLight(profile.totalWords)} size={96} mood="curious" /> : <img src={shyraqFlame} width={96} height={96} alt="" loading="lazy" />}
                <h3>{c.noTopic}</h3>
                <p>{c.tryTopic}</p>
                <div className="flex flex-col gap-2 min-[26rem]:flex-row">
                  <button className="btn-ghost flex-1" onClick={() => setTopic("all")}>
                    {c.back}
                  </button>
                  <button className="btn-primary flex-1" onClick={() => setShowGuide(true)}>
                    {nav.pick}
                  </button>
                </div>
              </div>
            )}

            {books?.length === 0 && (
              <div className="kid-card empty-state col-span-full">
                {shyrakShell ? <Bookser readingLight={readingLight(profile.totalWords)} size={96} mood="curious" /> : <img src={shyraqFlame} width={96} height={96} alt="" loading="lazy" />}
                <h3>{c.empty}</h3>
                <p>{c.starter(STARTER_COUNT)}</p>
                <button
                  className="btn-primary w-full"
                  disabled={installing}
                  onClick={() => void addStarter()}
                >
                  {installing ? c.installing : <><Download className="w-5 h-5 inline -mt-0.5 mr-1.5" strokeWidth={2.4} />{c.download(STARTER_COUNT)}</>}
                </button>
                <p className="kid-card-meta">{c.ownHint}</p>
              </div>
            )}
            {books && topic === "all" && !shyrakShell && <MyBooksRow entries={ownEntries} language={language} wide={wide} highlightId={highlightId}
              onOpen={openBook} onAdd={startUpload} mascot={shyrakShell ? <Bookser size={72} mood="curious" /> : <img src={shyraqFlame} width={72} height={72} alt="" loading="lazy" />} />}
            {shelves && [
              ...(shyrakShell && topic === "all" && ownEntries.length
                ? [{ id: "family", heading: my.shelf, entries: ownEntries }] : []), ...shelves,
            ].map((shelf, shelfIndex) => wide
              ? <section key={shelf.id} className="book-feed-section" aria-labelledby={`shelf-${shelf.id}`}>
                  <h3 id={`shelf-${shelf.id}`} className="book-feed-heading">{shelf.heading}</h3>
                  <div className="book-grid" role="list">
                    {shelf.entries.map((entry, index) => <BookCard key={entry.book.id} entry={entry} index={index} onOpen={openBook}
                      fresh={entry.book.id === highlightId} sizes="(min-width: 75rem) 22rem, 30vw" />)}
                  </div>
                </section>
              : <BookFeed key={shelf.id} id={`shelf-${shelf.id}`} heading={shelf.heading} entries={shelf.entries}
                  primary={shelfIndex === 0 && (shyrakShell || topic !== "all" || !ownEntries.length)}
                  language={language} highlightId={highlightId} onOpen={openBook} />)}
            {books && books.length > 0 && !hasStarters && <div className="card p-5 text-center col-span-full space-y-3 starter-offer">
              <JacketPreview books={starterBooks.filter(book => book.language === language).map(({ title, coverEmoji }) => ({ title, coverEmoji, language }))} />
              <p className="font-display font-bold text-ink dark:text-white">{c.more(STARTER_COUNT)}</p>
              <button className="btn-primary w-full" disabled={installing} onClick={() => void addStarter()}>
                {installing ? c.installing : <><Download className="w-5 h-5 inline -mt-0.5 mr-1.5" strokeWidth={2.4} />{c.download(STARTER_COUNT)}</>}
              </button>
            </div>}
            {shelfBooks && (shelfBooks.hidden > 0 || allAges) && <button type="button" className="bar-link all-ages"
              aria-pressed={allAges} onClick={() => setAllAges(value => !value)}>
              {allAges ? (feedLabels[language] ?? feedLabels.ru).fewerAges : (feedLabels[language] ?? feedLabels.ru).allAges(shelfBooks.hidden)}
            </button>}
          </div>

          <div className="shelf-more" lang={language}>
            <button className="btn-ghost shelf-guide" onClick={() => setShowGuide(true)}><Sparkles size={20} aria-hidden="true" />{nav.pick}</button>
            {ownBooks.length > 0 && <button className="bar-link own-books" onClick={() => setShowOwn(true)}><LockKeyhole size={17} aria-hidden="true" />{nav.manage}</button>}
          </div>
      </section>
      <ChildTabBar profileId={profile.id} current="library" onAdd={startUpload} onReselect={() => setTopic("all")} />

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

      <OwnTaleDialog uid={user.uid} open={showUpload} onClose={() => setShowUpload(false)} onCreated={id => { setTopic("all"); setJustAdded(id); setHighlightId(id); reload(); window.setTimeout(() => setHighlightId(null), 6000); }} />

      {modeFor && <ReadModeChooser book={modeFor.entry.book} profileId={profile.id} from={modeFor.from} closeLabel={nav.close} onClose={() => setModeFor(null)} />}

      {showGuide && (
        <BookGuideDialog
          key={language} open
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
          onBookAdded={async (bookId) => {
            // Stay in the library so the child actually sees the new book
            // appear, instead of being thrown straight into the reader.
            setShowGuide(false);
            setTopic("all");
            await reload();
            setHighlightId(bookId);
            toast({ icon: "📚", title: c.added });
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
        <RoomSheet returnFocus=".own-books" title={c.own} onClose={() => setShowOwn(false)} className="own-books-sheet space-y-4">
          <div className="sheet-toolbar">
            <h2 className="font-display font-extrabold text-xl text-ink dark:text-white">{c.own}</h2>
            <CloseButton label={nav.close} onClick={() => setShowOwn(false)} />
          </div>
          <p className="text-sm text-ink-faint">{c.warning}</p>
          <ul className="own-books-list">
            {ownBooks.map(book => <li key={book.id}>
              <BookJacket book={book} sizes="56px" />
              <span className="own-book-title">{book.title}<small>{unitCount(language, "words", book.totalWords)} · {topics.pages(book.pages.length)}</small></span>
              <button className="book-delete" onClick={() => void handleRename(book)} aria-label={my.rename + ": " + book.title}><PencilLine size={20} strokeWidth={2.2} aria-hidden="true" /></button>
              <button className="book-delete" onClick={() => void handleDelete(book)} aria-label={c.remove}><Trash2 size={20} strokeWidth={2.2} aria-hidden="true" /></button>
            </li>)}
          </ul>
        </RoomSheet>
      )}

      {showProgress && (
        <RoomSheet returnFocus={shyrakShell ? ".dock-activities" : ".dock-progress"} title={nav.progress} onClose={() => setShowProgress(false)} className="progress-sheet space-y-5">
            <div className="sheet-toolbar">
              <div className="flex items-center gap-2">
                <ProfileAvatar profileId={profile.id} value={profile.avatar} size={38} language={language} />
                <div>
                  <h2 className="font-display font-extrabold text-xl text-ink dark:text-white leading-none">{nav.progress}</h2>
                  <p className="text-sm text-ink-faint">{profile.name}</p>
                </div>
              </div>
              <CloseButton label={nav.close} onClick={() => setShowProgress(false)} />
            </div>

            <ReadingMetrics books={profile.booksCompleted} time={durationText(language, profile.totalMs)} pace={avgWpm} coins={profile.coins ?? 0} />

            <RewardsPanel language={language} coins={profile.coins ?? 0} />

            <div>
              <p className="font-display font-bold text-ink dark:text-white mb-2">{nav.languages}</p>
              <div className="grid grid-cols-3 gap-3 text-center">
                {LANGUAGES.map((l) => (
                  <div key={l.value} className="rounded-2xl bg-black/[0.03] dark:bg-white/5 p-3">
                    <p className="text-xl"><LanguageMark language={l.value} /></p>
                    <p className="font-display font-extrabold text-lg text-ink dark:text-white">{profile.byLanguage?.[l.value]?.books ?? 0}</p>
                    <p className="text-xs text-ink-faint break-words">{c.languages[l.value]}</p>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <p className="font-display font-bold text-ink dark:text-white mb-2"><BookserIcon value="cup" line size={17} /> {PROGRESS[language].badges}</p>
              {achievements.length === 0
                ? <p className="text-sm text-ink-faint">{nav.empty}</p>
                : (
                  <div className="grid sm:grid-cols-2 gap-2">
                    {[...achievements].sort((a, b) => b.earnedAt - a.earnedAt).map((a) => {
                      const def = badgeById(a.id); if (!def) return null;
                      return <AchievementBadge key={a.id} badge={def} />;
                    })}
                  </div>
                )}
            </div>

            {completedSessions.length > 0 && (
              <div>
                <p className="font-display font-bold text-ink dark:text-white mb-2"><BookserIcon value="book" line size={17} /> {nav.finished}</p>
                <div className="space-y-2">
                  {completedSessions.map((s) => (
                    <div key={s.id} className="rounded-2xl border border-black/5 dark:border-white/5 p-3 flex items-center justify-between">
                      <div>
                        <p className="font-bold text-sm text-ink dark:text-white">
                          <LanguageMark language={s.language} /> <span className="sr-only">{c.languages[s.language]} </span><span lang={s.language}>{s.bookTitle}</span>
                        </p>
                        <p className="text-xs text-ink-faint">{unitCount(language, "words", s.wordsRead)} · {durationText(language, s.durationMs)}</p>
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
