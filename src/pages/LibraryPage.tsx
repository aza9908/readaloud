import { readerIllustrationBand } from "@/lib/ageIllustrations";
import { IllustrationAgeProvider } from "@/components/IllustrationAge";
import { BookserIcon, LanguageMark } from "@/components/BookserIcon";
import { resumeWord } from "@/lib/readingEdition";
import { pageWordOffsets, positionPercent } from "@/lib/readingProgress";
import starterBooks from "@/lib/starterBooks.json";
import { BookJacket, JacketPreview } from "@/components/BookJacket";
import { ReadingMetrics, AchievementBadge } from "@/components/ReadingMetrics";
import { CloseButton, RoomSheet } from "@/components/RoomControls";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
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
import { ReadingWorld } from "@/components/ReadingWorld";
import { UploadBookDialog } from "@/components/UploadBookDialog";
import { useToast } from "@/components/Toast";
import { ChevronLeft, ChevronRight, ArrowRight, Library, Plus, Sparkles, Trash2, Trophy, Download, Shirt, Gift, Layers, LockKeyhole } from "lucide-react";
import { BookGuideDialog } from "@/components/BookGuideDialog";
import { RewardsPanel } from "@/components/RewardsPanel";
import { AvatarShop } from "@/components/AvatarShop";
import { RewardsStore } from "@/components/RewardsStore";
import { Leaderboard } from "@/components/Leaderboard";
import { CardCollection } from "@/components/CardCollection";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { StreakBadge } from "@/components/StreakBadge";
import {
  AGE_BANDS, BAND_LABEL, BAND_HINT, bandForAge, bandForBook, fitFor,
  pickBlockReason, PICK_BLOCK_MESSAGE, type AgeBand,
} from "@/lib/readingLevel";
import { installStarterLibrary, STARTER_COUNT } from "@/lib/starterLibrary";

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
  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);
  /** Book just added via the guide — pulled to the top and highlighted. */
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [showShop, setShowShop] = useState(false);
  const [showRewards, setShowRewards] = useState(false);
  const [showRating, setShowRating] = useState(false);
  const [showCards, setShowCards] = useState(false);
  const [bandFilter, setBandFilter] = useState<AgeBand | "all">("all");
  /** Открываем категорию ребёнка при первой загрузке профиля. */
  const bandInitedRef = useRef(false);

  const reload = useCallback(async () => {
    if (!user) return;
    setBooksUnavailable(false);
    try {
      const next = await getBooks(user.uid, language);
      setBooks(next);
      return next;
    } catch {
      if (!document.hidden) setBooksUnavailable(true);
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
      if (p) {
        setLanguage(p.defaultLanguage);
        // Первый раз показываем категорию ребёнка, дальше не мешаем выбору.
        if (!bandInitedRef.current) {
          bandInitedRef.current = true;
          setBandFilter(bandForAge(p.age));
        }
      }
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
        fit: fitFor(profile.age, band),
        block: pickBlockReason(profile.age, band, profile.lastBookFit),
      };
    });
  }, [books, profile]);

  const visible = useMemo(() => {
    if (!decorated) return null;
    return bandFilter === "all" ? decorated : decorated.filter((d) => d.band === bandFilter);
  }, [decorated, bandFilter]);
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

  return (
    <IllustrationAgeProvider value={readerIllustrationBand(profile.age)}>
    <main className="world-shell library-shell">
      <header className="world-bar library-bar">
        <button className="bar-link" onClick={() => navigate("/profiles")}><ChevronLeft size={17} aria-hidden="true" />Читатели</button>
        <div className="library-reader"><ProfileAvatar profileId={profile.id} value={profile.avatar} size={30} /><span>{profile.name}</span></div>
        <div className="bar-actions">
          <StreakBadge streak={profile.streak ?? 0} lastReadDay={profile.lastReadDay} />
          <ThemeToggle />
        </div>
      </header>

      <ReadingWorld scene="observatory" labelledBy="library-title">
        <p className="world-kicker"><Library size={16} aria-hidden="true" />Книжная полка</p>
        <h1 id="library-title">Моя <br /><em>библиотека</em></h1>
        <dl className="shelf-stats">
          <div><dt>Прочитано книг</dt><dd>{profile.booksCompleted ?? 0}</dd></div>
          <div><dt>Прочитано слов</dt><dd>{(profile.totalWords ?? 0).toLocaleString("ru")}</dd></div>
        </dl>
        <button className="world-primary library-guide" onClick={() => setShowGuide(true)}>Подобрать книгу <ArrowRight size={17} aria-hidden="true" /></button>
      </ReadingWorld>

      <section className="library-shelf" aria-labelledby="bookshelf">
        <div className="collection-heading">
          <h2 id="bookshelf" tabIndex={-1}>Выбери сказку</h2>
          <LibraryDock onProgress={() => setShowProgress(true)} activities={[
            { label: "Рейтинг", icon: Trophy, open: () => setShowRating(true) },
            { label: "Хотелки", icon: Gift, open: () => setShowRewards(true) },
            { label: "Герои", icon: Shirt, open: () => setShowShop(true) },
            { label: "Карточки", icon: Layers, open: () => setShowCards(true) },
            { label: "Отчёт для родителя", icon: LockKeyhole, open: () => navigate("/dashboard?profile="+encodeURIComponent(profile.id)) },
          ]} />
        </div>
          <div className="shelf-filter" role="group" aria-label="Язык книг">
            {LANGUAGES.map((l) => (
              <button key={l.value} aria-pressed={language === l.value} onClick={() => setLanguage(l.value)}
                className={`chip shrink-0 ${language === l.value ? "chip-on" : "chip-off"}`}>
                <LanguageMark language={l.value} /> {l.label}
              </button>
            ))}
          </div>

          {/* Возрастные категории. По умолчанию открыта категория ребёнка —
              так он сразу видит подходящее, а не весь список вперемешку. */}
          <div className="shelf-filter age-filter" role="group" aria-label="Возраст читателя">
            <span className="text-xs font-bold text-ink-faint shrink-0 mr-0.5">Возраст</span>
            <button
              onClick={() => setBandFilter("all")} aria-pressed={bandFilter === "all"}
              className={`chip shrink-0 ${bandFilter === "all" ? "chip-on" : "chip-off"}`}
            >
              Все
            </button>
            {AGE_BANDS.map((b) => {
              const isMine = b === bandForAge(profile.age);
              return (
                <button
                  key={b}
                  onClick={() => setBandFilter(b)} aria-pressed={bandFilter === b}
                  className={`chip shrink-0 ${bandFilter === b ? "chip-on" : "chip-off"}`}
                >
                  {BAND_LABEL[b].ru}
                  {isMine && <span className="ml-1 text-[10px] opacity-70">твой</span>}
                </button>
              );
            })}
          </div>

          <div className="shelf-books grid gap-4">
            {booksUnavailable && <div className="card p-5" role="status">
              Не удалось загрузить книги. <button className="bar-link underline" onClick={() => void reload()}>Повторить</button>
            </div>}
            {books === null && !booksUnavailable && (
              Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="card p-4 flex gap-4 animate-pulse">
                  <div className="w-20 h-20 rounded-2xl bg-black/5 dark:bg-white/5" />
                  <div className="flex-1 space-y-2 py-2">
                    <div className="h-4 w-2/3 rounded bg-black/5 dark:bg-white/5" />
                    <div className="h-3 w-1/2 rounded bg-black/5 dark:bg-white/5" />
                  </div>
                </div>
              ))
            )}
            {/* Книги есть, но в выбранной категории пусто. Частый случай для
                малышей: готовые сказки в основном для 6–7 лет и старше. */}
            {books && books.length > 0 && visible && visible.length === 0 && (
              <div className="card p-8 text-center col-span-full space-y-4">
                <JacketPreview books={books} />
                <div>
                  <p className="font-display font-bold text-lg text-ink dark:text-white">
                    В категории «{bandFilter === "all" ? "" : BAND_LABEL[bandFilter as AgeBand].ru}» пока нет книг
                  </p>
                  <p className="text-sm text-ink-faint mt-1">
                    Можно подобрать сказку под этот возраст — она сгенерируется специально
                    для {profile.name}.
                  </p>
                </div>
                <div className="flex flex-col gap-2 min-[26rem]:flex-row">
                  <button className="btn-ghost flex-1" onClick={() => setBandFilter("all")}>
                    Показать все
                  </button>
                  <button className="btn-primary flex-1" onClick={() => setShowGuide(true)}>
                    <Sparkles className="w-5 h-5 inline -mt-0.5 mr-1.5" strokeWidth={2.4} />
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
            {(highlightId && visible
                ? [...visible].sort((a, b) =>
                    a.book.id === highlightId ? -1 : b.book.id === highlightId ? 1 : 0)
                : visible
              )?.map(({ book, band, fit, block }, i) => {
              const prog = progressByBook.get(book.id);
              const pct = prog?.open ? positionPercent(pageWordOffsets(book.pages), prog.open.currentPage, resumeWord(book, prog.open)) : 0;
              const openBook = () => {
                if (block) {
                  toast({ icon: "📘", title: "Сначала книга по возрасту", description: PICK_BLOCK_MESSAGE[block].ru });
                  return;
                }
                navigate(`/read/${book.id}?profile=${profile.id}`);
              };
              return (
                <div
                  key={book.id}
                  data-book-id={book.id}
                  className={`book-tile card p-4 flex items-center gap-4 transition-all duration-200 animate-fade-up ${
                    block ? "opacity-60" : "hover:-translate-y-0.5 hover:shadow-lift"
                  } ${book.id === highlightId ? "ring-2 ring-brand-400 shadow-lift" : ""}`}
                  style={{ animationDelay: `${Math.min(i, 5) * 35}ms` }}
                >
                  <button className="shelf-choice flex-1 min-w-0 text-left" onClick={openBook}>
                    <BookJacket book={book} sizes="(min-width: 75rem) 350px, (min-width: 44rem) 38vw, 96px" />
                    <div className="shelf-caption min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="book-tile-title font-display font-bold text-ink dark:text-white">{book.title}</p>
                        {book.id === highlightId && (
                          <span className="shrink-0 rounded-full bg-brand-500 text-white text-[10px] font-extrabold px-2 py-0.5">
                            НОВАЯ
                          </span>
                        )}
                        {prog?.completed && <span role="img" aria-label="Прочитано"><BookserIcon value="star" size={19} /></span>}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        {/* Возрастная категория книги — считается из текста */}
                        <span
                          className={`rounded-full text-[10px] font-extrabold px-2 py-0.5 ${
                            fit === "below"
                              ? "bg-black/[0.06] dark:bg-white/10 text-ink-faint"
                              : fit === "above"
                                ? "bg-brand-500/12 text-brand-600 dark:text-brand-300"
                                : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400"
                          }`}
                        >
                          {BAND_LABEL[band].ru}
                        </span>
                        {fit === "below" && (
                          <span className="text-[10px] text-ink-faint">{BAND_HINT[band].ru}</span>
                        )}
                        {fit === "above" && (
                          <span className="text-[10px] text-brand-500 font-bold">вызов</span>
                        )}
                      </div>
                      <p className="text-xs text-ink-faint mt-0.5">
                        {book.totalWords} слов · {book.pages.length} стр.
                        {book.readingCategory === "reference" ? " · справочный текст" : book.isCustom && " · своя"}
                      </p>
                      {block && (
                        <p className="text-[11px] text-ink-faint mt-1 leading-snug">
                          <BookserIcon value="🔒" size={13} line /> Сначала прочитай книгу по возрасту
                        </p>
                      )}
                      {pct > 0 && !prog?.completed && (
                        <div className="mt-2 h-1.5 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden">
                          <div className="h-full bg-brand-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
                        </div>
                      )}
                      {!block && (
                        <span className="shelf-read-cue">
                          {prog?.open ? "Продолжить" : prog?.completed ? "Перечитать" : "Читать"}
                          <ChevronRight size={14} aria-hidden="true" />
                        </span>
                      )}
                    </div>
                  </button>
                  {book.isCustom && (
                    <button className="book-delete text-ink-faint hover:text-red-500 shrink-0" onClick={() => void handleDelete(book)} aria-label="Удалить"><Trash2 className="w-4 h-4" strokeWidth={2.2} /></button>
                  )}
                </div>
              );
            })}
          </div>

          <button
            className="add-book"
            onClick={() => setShowUpload(true)}
          >
            <Plus className="w-5 h-5 inline -mt-0.5 mr-1" strokeWidth={2.6} />Добавить свою книгу
          </button>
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

      <UploadBookDialog uid={user.uid} open={showUpload} onClose={() => setShowUpload(false)} onCreated={reload} />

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
                ?.scrollIntoView({ behavior: "smooth", block: "center" });
            });
            window.setTimeout(() => setHighlightId(null), 6000);
          }}
        />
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
