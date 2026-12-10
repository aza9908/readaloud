import { resumeWord } from "@/lib/readingEdition";
import { readerIllustrationBand } from "@/lib/ageIllustrations";
import { IllustrationAgeProvider } from "@/components/IllustrationAge";
import { BookJacket } from "@/components/BookJacket";
import { FloatingGo } from "@/components/FloatingGo";
import { BookserIcon } from "@/components/BookserIcon";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useRoute, useSearch } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import {
  completeSession,
  getBook,
  getProfile,
  saveSessionProgress,
  openReadingSession,
} from "@/lib/firestore";
import { checkAndAwardBadges } from "@/lib/achievements";
import { SPEECH_LANG_TAGS, type Book, type ChildProfile, type Language } from "@/lib/types";
import { useSpeechReader, type ProgressSnapshot } from "@/hooks/useSpeechReader";
import { phraseRecordingAvailable } from "@/hooks/useRecordedPhrase";
import { PronunciationSheet } from "@/components/PronunciationSheet";
import { SPEECH_SERVICE_ENABLED, narrationChunks } from "@/lib/speechService";
import { transferLink } from "@/lib/appAddress";
import { KaraokeText } from "@/components/KaraokeText";
import { Fireworks } from "@/components/Fireworks";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useToast } from "@/components/Toast";
import { CoinCounter } from "@/components/CoinCounter";
import { CurrentWord } from "@/components/CurrentWord";
import { useGuideVoice, type GuideAudio } from "@/hooks/useGuideVoice";
import { GuideSettingsButton, useGuidePreferences } from "@/components/GuidePreferences";
import { ReadingGuide } from "@/components/ReadingGuide";
import { createComboStore, pageStars } from "@/lib/readingCombo";
import { MISSION, stuckLine, WALLET } from "@/lib/shyraqLines";
import { AUTO_TURN_AFTER_LINE_MS, AUTO_TURN_MS, AUTO_TURN_WAIT_LIMIT_MS } from "@/lib/spokenTiming";
import { completeMission, earnedToday, localDay, markWalletShown, missionActive, missionReward, readFirstRun, shouldShowWallet, writeFirstRun, type FirstRunState } from "@/lib/firstRun";
import { AvatarShop } from "@/components/AvatarShop";
import { ShyraqDialog, shyraqCopy } from "@/components/ShyraqDialog";
import { ShyraqTalk } from "@/components/ShyraqTalk";
import { VoiceCapture } from "@/lib/voiceCapture";
import { talkLines } from "@/lib/talkSession";
import { CoinBurst, PageCoins, PageRewards, coinOrigins, type CoinOrigin } from "@/components/PageCoins";
import { playEffect } from "@/lib/tapSound";
import guideLines from "@/lib/guideLines.json";
import { pageWordOffsets, positionPercent } from "@/lib/readingProgress";
import { pageIllustrations } from "@/lib/pageIllustrations";
import { StoryScene } from "@/components/StoryScene";
import { BackButton, RoomSheet } from "@/components/RoomControls";
import { ChevronLeft, ChevronRight, Bookmark, Minus, Plus, Ear, Mic, Pause, SkipForward, RotateCcw, Share2, Volume2, Star, Flame, BookA, Flag, Coins } from "lucide-react";
import { ShyraqAvatar } from "@/components/ShyraqAvatar";
import { TrickyWordsSheet } from "@/components/TrickyWordsSheet";
import { pickTrickyWords, plainWord } from "@/lib/trickyWords";
import { updateStreakAndHardWords, awardPage, grantCard } from "@/lib/firestore";
import { bandForBook } from "@/lib/readingLevel";
import { AWARD_EXPLANATION, readerWordValue } from "@/lib/coins";
import { drawCard, CARDS } from "@/lib/cards";
import { CardReveal } from "@/components/CardCollection";
import { successFeedback } from "@/lib/haptics";
import { RetellDialog } from "@/components/RetellDialog";
import { ShyraqQuestions } from "@/components/ShyraqQuestions";
import type { RetellGrade } from "@/lib/retell";
import { bookSource, LICENSE_NAME } from "@/lib/bookCredits";
import { readerTypeSize, saveReaderTypeSize, syllablesEnabled, TYPE_MAX, TYPE_MIN } from "@/lib/readerSettings";
import { showsSyllables } from "@/lib/syllableDisplay";
import { bookStressFor, glossaryFor, glossaryIndex, glossaryKey, glossarySpeech } from "@/lib/glossary";
import { bookStressTable, narrationText } from "@/lib/narrationStress";
import { GlossaryBubble, type GlossaryTarget } from "@/components/GlossaryBubble";

const AUTOSAVE_MS = 15_000; // READ-10
/**
 * Retelling (пересказ) checkpoints.
 * Books here are short (3-8 pages), so a fixed "every 3 pages" rule never
 * fired on a 3-page book (page 3 is the last page and goes straight to the
 * finish). Instead: one checkpoint at the midpoint of short books, then
 * every 3 pages for longer ones. Never on the final page.
 */
function retellCheckpoints(totalPages: number): Set<number> {
  const marks = new Set<number>();
  if (totalPages < 3) return marks;              // too short to interrupt
  if (totalPages <= 4) {
    marks.add(Math.floor(totalPages / 2) - 1);   // midpoint (0-based page just read)
    return marks;
  }
  for (let p = 2; p < totalPages - 1; p += 3) marks.add(p);
  return marks;
}

const ReadingSurface = memo(function ReadingSurface({ language, words, paragraphSizes, registerWordEl, fontSizePx, onWord, onHoverWord, spokenIndex, syllables, glossary, onGloss, band }: {
  language: Book["language"];
  words: string[];
  paragraphSizes: number[];
  registerWordEl: (index: number, el: HTMLElement | null) => void;
  fontSizePx: number;
  onWord?: (index: number) => void;
  onHoverWord?: (index: number) => void;
  spokenIndex: number | null;
  syllables: boolean;
  glossary: ReadonlySet<string>;
  onGloss?: (index: number, element: HTMLElement) => void;
  band?: string;
}) {
  return <div className="reading-canvas" lang={language} data-band={band}>
    <KaraokeText words={words} paragraphSizes={paragraphSizes} registerWordEl={registerWordEl} language={language}
      fontSizePx={fontSizePx} onWord={onWord} onHoverWord={onHoverWord} spokenIndex={spokenIndex}
      syllables={syllables} glossary={glossary} onGloss={onGloss} />
  </div>;
});

function wordPronunciation(word: string | undefined) {
  return word?.replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "") ?? "";
}

function deviceStore(): Storage | undefined {
  try { return localStorage; } catch { return undefined; }
}

function fmtClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default function ReadingPage() {
  const [, params] = useRoute("/read/:bookId");
  const search = useSearch();
  return <ReadingSessionPage key={(params?.bookId || "")+"?"+search} />;
}

function ReadingSessionPage() {
  const { user } = useAuth();
  const [, params] = useRoute("/read/:bookId");
  const search = useSearch();
  const [, navigate] = useLocation();
  const toast = useToast();

  const bookId = params?.bookId ?? "";
  const profileId = new URLSearchParams(search).get("profile") ?? "";

  useEffect(() => { window.scrollTo(0, 0); }, [bookId, profileId]);

  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [savingExit, setSavingExit] = useState(false);
  const readyToSave = useRef(false);
  const priorSkipped = useRef(0);
  const priorStruggles = useRef<string[]>([]);
  const [book, setBook] = useState<Book | null>(null);
  /** «Источник» sheet: who wrote, translated and drew the book, and its licence (CC BY asks for this). */
  const [showSource, setShowSource] = useState(false);
  const [profile, setProfile] = useState<ChildProfile | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const band = book ? bandForBook(book) : undefined;
  // Bigger letters for the youngest bands; the child's A−/A+ choice is kept per band.
  const [fontSizePx, setFontSizePx] = useState(() => readerTypeSize(deviceStore(), profileId, "8-9"));
  useEffect(() => { if (band) setFontSizePx(readerTypeSize(deviceStore(), profileId, band)); }, [profileId, band]);
  function adjustType(delta: number) {
    setFontSizePx(saveReaderTypeSize(deviceStore(), profileId, band ?? "8-9", fontSizePx + delta));
  }
  // Long words in syllables for 4-5 and 6-7 books, unless a parent turned it off.
  const syllablesOn = useMemo(() => showsSyllables(band) && syllablesEnabled(deviceStore(), profileId), [band, profileId]);
  // Words a child may not know: dotted underline, a tap opens the meaning.
  const glossIndex = useMemo(() => glossaryIndex(book ? glossaryFor(book) : []), [book]);
  const glossKeys = useMemo(() => new Set(glossIndex.keys()), [glossIndex]);
  const [gloss, setGloss] = useState<GlossaryTarget | null>(null);
  // Russian stress marks for the voice only (never shown): homographs, rare words, names.
  const narrationStress = useMemo(() => bookStressTable(book ? bookStressFor(book) : undefined), [book]);
  const [resumePrompt, setResumePrompt] = useState<{
    page: number;
    wordIndex: number;
    wordsRead: number;
    durationMs: number;
  } | null>(null);
  const [finished, setFinished] = useState(false);
  const [completionSave, setCompletionSave] = useState<"idle" | "saving" | "error">("idle");
  const committingCompletion = useRef(false);
  const [retellFor, setRetellFor] = useState<{ from: number; to: number } | null>(null);
  /** The end of a book: retell the whole story (may be skipped), then Shyraq's questions. */
  const [finishStep, setFinishStep] = useState<"retell" | "questions" | null>(null);
  /** The last graded retelling of this book, kept in the session for the parent's report. */
  const lastRetell = useRef<{ score: number; missed: string[] } | null>(null);
  /** Результат вопросов — влияет на бонус и показывается в итоге. */
  const [quizResult, setQuizResult] = useState<{ correct: number; total: number } | null>(null);
  const [coins, setCoins] = useState(0);
  const [streakInfo, setStreakInfo] = useState<{ streak: number; grew: boolean } | null>(null);
  const [pageAward, setPageAward] = useState<{ page: number; coins: number; origins: CoinOrigin[]; event: number } | null>(null);
  const [pendingRewardPage, setPendingRewardPage] = useState<number | null>(null);
  const [pageDone, setPageDone] = useState(false);
  const [guideMessage, setGuideMessage] = useState<"idle" | "turn" | "complete" | "praise" | null>(null);
  // Серия, звёзды и реакции Шырака. Серия живёт во внешнем сторе, чтобы чтение не перерисовывало страницу.
  const combo = useMemo(createComboStore, []);
  const pageMisses = useRef(0);
  const [cheer, setCheer] = useState<number | null>(null);
  const [stars, setStars] = useState<{ page: number; count: number } | null>(null);
  const bookStars = useRef(new Map<number, number>());
  // Bookbot-style warm-up on tricky words before a new book, and the same list as a glossary later.
  const [tricky, setTricky] = useState<"warmup" | "glossary" | null>(null);
  const [guideError, setGuideError] = useState(false);
  const [spokenWord, setSpokenWord] = useState<{ index: number; text: string; language: Language } | null>(null);
  /** What Shyraq is saying right now, shown in his speech bubble phrase by phrase. */
  const [saying, setSaying] = useState<{ phrases: string[]; language: Language; key: number } | null>(null);
  /** A burst of coins at the wallet (page) or on the finish sheet (book); the number restarts it. */
  const [coinBurst, setCoinBurst] = useState(0);
  const [sceneOpen, setSceneOpen] = useState(false);
  const [shyraqOpen, setShyraqOpen] = useState(false);
  /** The hands-free talk with Shyraq; the microphone is created inside the tap that opens it. */
  const [talk, setTalk] = useState<{ capture: VoiceCapture | null } | null>(null);
  const guide = useGuidePreferences();
  const guideRef = useRef(guide);
  guideRef.current = guide;
  const guideLanguage = book && book.language !== "en" ? book.language : guide.language;
  const { activate: activateGuide, isReady: audioReady, speak: speakGuide, prepare: prepareGuide, playing: guidePlaying, stop: stopGuideAudio, subscribeVoiceLevel } = useGuideVoice();
  const voiceInUse = useRef(false);
  const guideRun = useRef(0);
  const releaseInput = useRef<number>();
  const confirmedPages = useRef<Record<string, number[]>>({});
  const positions = useRef(new Map<number, number>());
  const advancingManually = useRef(false);
  const autoHints = useRef(new Set<string>());
  /** Выпавшая за книгу карточка — показываем после празднования. */
  const [wonCard, setWonCard] = useState<(typeof CARDS)[number] | null>(null);
  /** Что реально начислено за книгу — с причиной, если срезали. */
  const [awardInfo, setAwardInfo] = useState<{
    coins: number; baseCoins: number; reason: keyof typeof AWARD_EXPLANATION;
  } | null>(null);
  const baseCoinsRef = useRef(0);
  /** First run: Mission 1 (read the first page) and the one-time wallet bubble. See firstRun.ts. */
  const [firstRun, setFirstRun] = useState<FirstRunState | null>(() => { try { return readFirstRun(localStorage, profileId); } catch { return null; } });
  const firstRunRef = useRef(firstRun);
  const [missionDone, setMissionDone] = useState<{ page: number; coins: number } | null>(null);
  const [wallet, setWallet] = useState(false);
  const walletToSay = useRef(false);
  /** The page whose praise (or wallet line) is promised but not yet said; the auto turn waits for it. */
  const praisePending = useRef<number | null>(null);
  const [heroShop, setHeroShop] = useState(false);
  const coinsRef = useRef(0);

  /* ── Session bookkeeping (base + delta model) ──
   * base*Ref   — totals carried over from PREVIOUS visits (restored session)
   * saved*Ref  — totals already written to Firestore (session doc + aggregates)
   * The hook's wordsRead / elapsedMs accumulate across pages within THIS visit,
   * so totals are always: base + hookValue.                                    */
  const baseWordsRef = useRef(0);
  const baseMsRef = useRef(0);
  const savedWordsRef = useRef(0);
  const savedMsRef = useRef(0);
  const lastAutosaveRef = useRef(0);
  const latestSnapRef = useRef<ProgressSnapshot>({
    currentIndex: 0,
    wordsRead: 0,
    elapsedMs: 0,
    wpm: 0,
    struggledWords: [], skippedWords: 0,
  });
  const profileBeforeRef = useRef<ChildProfile | null>(null);
  const retellMarksRef = useRef<Set<number>>(new Set());
  const lastRetellPageRef = useRef(0);
  const restoreRef = useRef<{ wordIndex: number } | null>(null);

  // ── Load book, profile, and any open session ──
  useEffect(() => {
    if (!user) return;
    if (!bookId || !profileId) { setLoadError("В ссылке не указан читатель или книга."); return; }
    readyToSave.current = false;
    setLoadError("");
    let cancelled = false;
    void (async () => {
      const [b, p] = await Promise.all([
        getBook(bookId),
        getProfile(user.uid, profileId),
      ]);
      if (cancelled) return;
      if (!b || !p) { setLoadError("Эта книга или профиль не найдены в открытой семье."); return; }
      const open = await openReadingSession(user.uid,profileId,b);
      if (cancelled) return;
      setBook(b);
      setProfile(p);
      if (p) { baseCoinsRef.current = p.coins ?? 0; coinsRef.current = p.coins ?? 0; setCoins(p.coins ?? 0); }
      if (b) retellMarksRef.current = retellCheckpoints(b.pages.length);
      profileBeforeRef.current = p;
      {
        setSessionId(open.id);
        confirmedPages.current = open.verifiedPages || {};
        savedWordsRef.current = open.wordsRead;
        savedMsRef.current = open.durationMs;
        baseWordsRef.current = open.wordsRead || 0;
        baseMsRef.current = open.durationMs || 0;
        priorSkipped.current = open.skippedWords || 0;
        priorStruggles.current = open.struggledWords || [];
        if (open.wordsRead > 0 || open.currentPage > 0 || open.currentWordIndex > 0 || open.durationMs > 0) {
          setResumePrompt({
            page: Math.min(Math.max(0, open.currentPage || 0), b.pages.length - 1),
            wordIndex: resumeWord(b, open),
            wordsRead: open.wordsRead,
            durationMs: open.durationMs,
          });
        } else {
          readyToSave.current = true;
          // A fresh start: warm up on the hardest words once per reader and book.
          const seenKey = `bookser.warmup.${profileId}.${bookId}`;
          let seen = false;
          try { seen = !!localStorage.getItem(seenKey); localStorage.setItem(seenKey, "1"); } catch { /* Show it anyway. */ }
          // Shyraq starts with the warm-up on his own, before any reading (parents can turn it off).
          if (!seen && guideRef.current.warmup && pickTrickyWords(b.pages, b.language, p.hardWords).length >= 2) setTricky("warmup");
        }
      }
    })().catch(() => { if (!cancelled) setLoadError("Не удалось открыть книгу. Проверьте соединение и убедитесь, что выбран её читатель."); });
    return () => {
      cancelled = true;
    };
  }, [user, bookId, profileId, retry]);

  // ── Derive words + paragraph sizes for the current page ──
  const pageOffsets = useMemo(() => pageWordOffsets(book?.pages ?? []), [book]);
  const illustrations = useMemo(() => book ? pageIllustrations(book) : [], [book]);
  const source = useMemo(() => book ? bookSource(book) : null, [book]);
  const pageContent = book?.pages[pageIndex] ?? "";
  const { words, paragraphSizes } = useMemo(() => {
    const paras = pageContent.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    const perPara = paras.map((p) => p.split(/\s+/).filter(Boolean));
    return { words: perPara.flat(), paragraphSizes: perPara.map((w) => w.length) };
  }, [pageContent, pageIndex]);

  // ── Persistence: throttled autosave + incremental aggregates ──
  const pageIndexRef = useRef(pageIndex);
  pageIndexRef.current = pageIndex;

  const persist = useCallback(
    async (s: ProgressSnapshot, force = false): Promise<boolean> => {
      if (!readyToSave.current || !user || !sessionId || !book) return true;
      const now = Date.now();
      if (!force && now - lastAutosaveRef.current < AUTOSAVE_MS) return true;
      lastAutosaveRef.current = now;
      const wordsRead = baseWordsRef.current + s.wordsRead;
      const durationMs = baseMsRef.current + s.elapsedMs;
      try {
        await saveSessionProgress(user.uid, profileId, sessionId, {
          currentPage: pageIndexRef.current, currentWordIndex: s.currentIndex,
          wordsRead, durationMs, wpm: durationMs > 3000 ? Math.round(wordsRead * 60000 / durationMs) : 0,
          skippedWords: priorSkipped.current + s.skippedWords,
          verifiedPages: confirmedPages.current,
          ...(book.readingRevision ? { readingRevision: book.readingRevision } : {}),
          nextWord: (book.pages[pageIndexRef.current]?.trim().split(/\s+/u)[s.currentIndex] || "").slice(0,80),
          struggledWords: [...new Set([...priorStruggles.current, ...s.struggledWords])].slice(-30),
          positionPct: positionPercent(pageOffsets, pageIndexRef.current, s.currentIndex), pageCount: book.pages.length,
        }, now);
        savedWordsRef.current = Math.max(savedWordsRef.current, wordsRead);
        savedMsRef.current = Math.max(savedMsRef.current, durationMs);
        return true;
      } catch {
        lastAutosaveRef.current = 0;
        return false;
      }
    }, [user, sessionId, profileId, book, pageOffsets],
  );

  const handleProgress = useCallback(
    (s: ProgressSnapshot) => {
      latestSnapRef.current = s;
      // Счётчик монет НЕ увеличиваем здесь. Раньше он рос на монету за слово,
      // хотя награда давно начисляется постранично, — ребёнок видел одно
      // число, а получал другое. Теперь счётчик двигают только реальные
      // начисления (awardPage и completeSession).
      void persist(s);
    },
    [persist],
  );

  // ── Page / book completion ──
  /**
   * Завершение книги идёт в два такта:
   *   1) вопросы по прочитанному,
   *   2) только потом подсчёт награды и празднование.
   * Раньше празднование с монетами показывалось сразу, а вопросы задавались
   * поверх него: ребёнок видел награду до того, как ответил, и его ответы ни
   * на что не влияли. Теперь награда — итог всей работы, включая вопросы.
   */
  const finishBook = useCallback(() => {
    // The retelling needs the microphone: live reading lets go of it first.
    readerRef.current.pause();
    setFinishStep(step => step ?? "retell");
  }, []);
  const keepRetell = useCallback((grade: RetellGrade) => {
    lastRetell.current = { score: grade.score, missed: grade.missed.slice(0, 3) };
  }, []);

  /** Вызывается после вопросов: считаем награду и показываем празднование. */
  const finalizeBook = useCallback((quizScore?: { correct: number; total: number }) => {
    if (committingCompletion.current || !user || !sessionId || !book || !profile) return;
    committingCompletion.current = true;
    setFinishStep(null);
    setQuizResult(quizScore ?? null);
    setCompletionSave("saving");
    void (async () => {
      let award;
      try {
        if (!await persist(latestSnapRef.current, true)) throw new Error("Checkpoint unavailable");
        award = await completeSession(user.uid, profileId, sessionId, book.language, savedMsRef.current, {
          bookId: book.id, wordsRead: savedWordsRef.current, band: bandForBook(book),
          childAge: profile.age, quiz: quizScore, retell: lastRetell.current ?? undefined,
        });
      } catch {
        committingCompletion.current = false;
        setCompletionSave("error");
        return;
      }
      setCompletionSave("idle");
      setFinished(true);
      setAwardInfo(award);
      if (award.coins > 0) { if (guideRef.current.effects) playEffect("coins"); setCoinBurst(Date.now()); }
      const before = profileBeforeRef.current ?? profile;
      coinsRef.current += award.coins;
      setCoins((c) => c + award.coins);
      // Обновляем серию и копилку трудных слов — результат покажем на итоге.
      const streakRes = await updateStreakAndHardWords(
        user.uid,
        profileId,
        latestSnapRef.current.struggledWords,
      );
      setStreakInfo(streakRes);

      // Карточка за дочитанную книгу. Выпадение детерминировано от книги,
      // поэтому перезагрузка страницы не даст «прокрутить» другую — иначе
      // награда превратилась бы в игровой автомат.
      if (book) {
        const card = drawCard(`book:${book.id}`, profile.cards ?? []);
        const granted = await grantCard(user.uid, profileId, `book:${book.id}`, card.id);
        if (granted) setWonCard(card);
      }
      const fresh = await checkAndAwardBadges(user.uid, profileId, before, {
        wordsThisSession: savedWordsRef.current,
        msThisSession: savedMsRef.current,
        booksJustCompleted: 1,
      });
      fresh.forEach((b, i) =>
        setTimeout(
          () => toast({ icon: b.icon, title: b.title, description: b.description }),
          800 + i * 1200,
        ),
      );
    })().catch(() => toast({ title: "Книга и ответы сохранены. Не удалось обновить дополнительные награды." }));
  }, [user, sessionId, book, profile, profileId, persist, toast]);

  const finishBookRef = useRef(finishBook);
  finishBookRef.current = finishBook;
  const wordsLenRef = useRef(words.length);
  wordsLenRef.current = words.length;
  const spokenCount = useMemo(() => words.filter(word => /[\p{L}\p{N}]/u.test(word)).length, [words]);
  const trickyWords = useMemo(() => book ? pickTrickyWords(book.pages, book.language, profile?.hardWords, 8) : [],
    [book, profile?.hardWords]);
  // Mark glossary words on the page with a soft dotted underline; class toggles only, no re-render.
  useEffect(() => {
    const keys = new Set(trickyWords.map(w => w.key));
    const spans = document.querySelectorAll<HTMLElement>(".reading-canvas [data-word-index]");
    spans.forEach(span => span.classList.toggle("word-tricky", keys.has(plainWord(span.textContent ?? ""))));
  }, [trickyWords, pageIndex, words]);
  const getVerifiedOnPage = useCallback(() => confirmedPages.current[pageIndex]?.length ?? 0, [pageIndex]);
  const pagesLenRef = useRef(book?.pages.length ?? 0);
  pagesLenRef.current = book?.pages.length ?? 0;

  const stopGuide = useCallback(() => {
    guideRun.current++;
    voiceInUse.current = false;
    clearTimeout(releaseInput.current);
    stopGuideAudio();
    setSpokenWord(null);
    setSaying(null);
    readerRef.current?.pauseForGuide(false);
  }, [stopGuideAudio]);

  // Karaoke inside Shyraq's bubble: the word he is saying lights up, said words settle, and only
  // the phrase being spoken is on screen. Classes toggle on the DOM so the page never re-renders.
  const showSaid = useCallback((index: number | null) => {
    const box = document.querySelector<HTMLElement>(".reader-guide .guide-karaoke");
    if (!box) return;
    box.querySelector(".word-narrated")?.classList.remove("word-narrated");
    box.querySelectorAll<HTMLElement>("[data-k]").forEach(span =>
      span.classList.toggle("word-said", index !== null && Number(span.dataset.k) < index));
    if (index === null) return;
    const word = box.querySelector(`[data-k="${index}"]`);
    word?.classList.add("word-narrated");
    const phrase = word?.parentElement;
    if (phrase && !phrase.hasAttribute("data-on")) {
      box.querySelector("[data-on]")?.removeAttribute("data-on");
      phrase.setAttribute("data-on", "");
    }
  }, []);

  /**
   * automatic: a line the child did not ask for (praise, the wallet, a hint). It waits until the
   * line being said has finished instead of cutting it, and its words appear only when it starts.
   */
  const playGuide = useCallback(async (parts: GuideAudio[], { automatic = false }: { automatic?: boolean } = {}) => {
    if (!parts.length) return "stopped";
    // Short sound effects (page turn, coins) never close the microphone: muting it there threw
    // away the first words of every new page. Only Shyraq's spoken lines pause listening.
    if (parts.every(part => "effect" in part)) return speakGuide(parts);
    // Everything Shyraq says appears in his bubble, lit word by word as he says it.
    const phrases: string[] = [];
    let offset = 0;
    let language: Language | null = null;
    const spoken = parts.map(part => {
      if ("effect" in part) return part;
      const text = "text" in part ? part.text : guideLines[part.language][part.line];
      const first = offset;
      offset += text.split(/\s+/).filter(Boolean).length;
      phrases.push(text);
      language ??= part.language;
      const inner = part.follow;
      return { ...part, follow: (word: number) => { inner?.(word); showSaid(first + word); } };
    });
    let id = 0;
    const begin = () => {
      id = ++guideRun.current;
      voiceInUse.current = true;
      clearTimeout(releaseInput.current);
      readerRef.current.pauseForGuide(true);
      if (phrases.length && language) setSaying({ phrases, language, key: id });
    };
    if (!automatic) begin();
    const status = await speakGuide(spoken, automatic ? { automatic, onStart: begin } : {});
    if (!id || guideRun.current !== id) return "stopped";
    setSaying(null);
    // The audio ends with TAIL_PAD_MS of quiet (useGuideVoice), so the microphone opens only after
    // the last sound has died away; on iPhone the switch to recording no longer eats it.
    releaseInput.current = window.setTimeout(() => {
      voiceInUse.current = false;
      readerRef.current.pauseForGuide(false);
    }, 160);
    return status;
  }, [speakGuide, showSaid]);

  const movePage = useCallback((next: number) => {
    const current = pageIndexRef.current;
    if (next < 0 || next >= pagesLenRef.current || current === next) return;
    readerRef.current.pause();
    stopGuide();
    positions.current.set(current, readerRef.current.getCursor());
    restoreRef.current = { wordIndex: positions.current.get(next) ?? 0 };
    setPageDone(false);
    setPageAward(null);
    setGuideMessage(null);
    setStars(null);
    pageMisses.current = 0;
    setGuideError(false);
    if (guide.effects) { activateGuide(); void playGuide([{ effect: "page" }]); }
    setPageIndex(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [activateGuide, guide.effects, playGuide, stopGuide]);

  const nextPage = useCallback(() => {
    const current = pageIndexRef.current;
    if (current + 1 >= pagesLenRef.current) { stopGuide(); finishBookRef.current(); return; }
    const finishedSavedPage = baseWordsRef.current > 0 && (positions.current.get(current) ?? -1) >= wordsLenRef.current;
    if (retellMarksRef.current.has(current) && current >= lastRetellPageRef.current &&
        (confirmedPages.current[current]?.length || finishedSavedPage)) {
      stopGuide();
      setRetellFor({ from: lastRetellPageRef.current, to: current });
      lastRetellPageRef.current = current + 1;
      return;
    }
    movePage(current + 1);
  }, [movePage, stopGuide]);

  const onWordsVerified = useCallback((indices: number[]) => {
    const page = pageIndexRef.current;
    const previous = confirmedPages.current[page] ?? [];
    const verified = [...new Set([...previous, ...indices])];
    confirmedPages.current = { ...confirmedPages.current, [page]: verified };
    const added = verified.length - previous.length;
    if (added > 0) {
      const crossed = combo.add(added);
      if (crossed) setCheer(crossed);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        for (const index of indices) {
          if (previous.includes(index)) continue;
          const el = document.querySelector<HTMLElement>('[data-word-index="' + index + '"]');
          if (!el) continue;
          el.classList.remove("word-verified-pop");
          void el.offsetWidth;
          el.classList.add("word-verified-pop");
          el.addEventListener("animationend", () => el.classList.remove("word-verified-pop"), { once: true });
        }
      }
    }
    return added;
  }, [combo]);

  const handlePageComplete = useCallback((celebrate = true) => {
    const page = pageIndexRef.current;
    const verified = confirmedPages.current[page] ?? [];
    const completed = verified.length > 0 && verified.length === spokenCount;
    readerRef.current.pause();
    setPageDone(true);
    setGuideMessage(completed ? "praise" : "complete");
    const earnedStars = pageStars(verified.length, spokenCount, pageMisses.current);
    setStars({ page, count: earnedStars });
    bookStars.current.set(page, Math.max(earnedStars, bookStars.current.get(page) ?? 0));
    const manually = advancingManually.current;
    advancingManually.current = false;
    const origins = celebrate ? coinOrigins(verified) : {};
    const note = async () => {
      if (!user || !bookId || !sessionId || !verified.length) return 0;
      setPendingRewardPage(page);
      try {
        if (!await persist(latestSnapRef.current, true)) throw new Error("Checkpoint unavailable");
        const result = await awardPage(user.uid, profileId, sessionId, bookId, page);
        if (result.coins > 0) {
          // Mission 1 is done the moment the first page pays; the wallet is explained once.
          const state = firstRunRef.current;
          const missionJustDone = missionActive(state);
          const explainWallet = shouldShowWallet(state, coinsRef.current, missionJustDone);
          if (state && (missionJustDone || explainWallet)) {
            let next = missionJustDone ? completeMission(state) : state;
            if (explainWallet) next = markWalletShown(next);
            firstRunRef.current = next;
            try { writeFirstRun(localStorage, profileId, next); } catch { /* Shown again next time at worst. */ }
            setFirstRun(next);
            if (missionJustDone) setMissionDone({ page, coins: result.coins });
            if (explainWallet) { setWallet(true); walletToSay.current = true; }
          }
          coinsRef.current += result.coins;
          setCoins(total => total + result.coins);
          if (pageIndexRef.current === page) {
            setPageAward({ page, coins: result.coins, origins: result.credited.flatMap(index => origins[index] ? [origins[index]] : []), event: Date.now() });
            if (celebrate) { successFeedback(); if (guide.effects) playEffect("coins"); setCoinBurst(Date.now()); }
          }
        }
        return result.coins;
      } finally {
        setPendingRewardPage(previous => previous === page ? null : previous);
      }
    };
    const guideBeforeSave = guideRun.current;
    // The page waits for the praise it was promised before it turns by itself (see the auto turn).
    const promise = celebrate && !manually && guide.spoken ? page : null;
    praisePending.current = promise;
    const settle = () => { if (praisePending.current === promise) praisePending.current = null; };
    void note().then(earned => {
      const sayWallet = walletToSay.current;
      walletToSay.current = false;
      if (!celebrate || manually || pageIndexRef.current !== page || guideRun.current !== guideBeforeSave) { settle(); return; }
      if (sayWallet) {
        // The first coins: Shyraq says what they are for instead of the usual praise.
        if (guide.spoken) window.setTimeout(() => {
          if (guideRun.current === guideBeforeSave) void playGuide([{ language: guideLanguage, text: WALLET[guideLanguage].line }], { automatic: true }).finally(settle);
          else settle();
        }, earned ? 650 : 0);
        else settle();
        return;
      }
      if (!completed || !guide.spoken) { settle(); return; }
      // The coin sound has played at the moment the coins landed; the praise follows it.
      window.setTimeout(() => {
        if (pageIndexRef.current === page && guideRun.current === guideBeforeSave) void playGuide([{ language: guideLanguage, line: "praise" }], { automatic: true }).finally(settle);
        else settle();
      }, earned ? 650 : 0);
    }).catch(() => { settle(); toast({ title: "Не удалось сохранить награду за страницу" }); });
    if (manually) nextPage();
  }, [spokenCount, user, profileId, bookId, sessionId, persist, guide.spoken, guide.effects, guideLanguage, nextPage, playGuide, toast]);

  const speechServiceEnabled = SPEECH_SERVICE_ENABLED && !!user && !!profile;
  const canRecordClips = speechServiceEnabled && phraseRecordingAvailable();
  const [practiceIndex, setPracticeIndex] = useState<number | null>(null);

  const reader = useSpeechReader({
    words,
    lang: SPEECH_LANG_TAGS[book?.language ?? "ru"],
    serverEnabled: speechServiceEnabled,
    onPageComplete: handlePageComplete,
    onWordsVerified,
    onProgress: handleProgress,
  });

  // Поделиться результатом: Web Share API на телефоне, иначе копирование.
  const shareResult = useCallback(async () => {
    const wpm = reader.wpm || latestSnapRef.current.wpm || 0;
    const text = `${profile?.name ?? "Ребёнок"} прочитал книгу «${book?.title ?? ""}» в Bookser` +
      (wpm ? ` — скорость ${wpm} слов/мин! 📚` : " 📚");
    try {
      if (navigator.share) {
        await navigator.share({ title: "Bookser", text });
      } else {
        await navigator.clipboard.writeText(text);
        toast({ icon: "📋", title: "Скопировано", description: "Можно отправить в мессенджер" });
      }
    } catch {
      /* пользователь отменил — это не ошибка */
    }
  }, [reader, profile, book, toast]);
  const readerRef = useRef(reader);
  readerRef.current = reader;

  // A finished page turns by itself after the praise, and listening resumes on the next page.
  // The turn never cuts Shyraq: while he speaks (or the praise is still on its way) it waits, and
  // it comes AUTO_TURN_AFTER_LINE_MS after he has finished. A tap on the arrow still turns at once.
  const autoResume = useRef(false);
  // When the page was finished, and whether Shyraq spoke after that (the praise, the wallet line).
  const doneAt = useRef(0);
  const spokeAfterDone = useRef(false);
  useEffect(() => { doneAt.current = pageDone ? Date.now() : 0; spokeAfterDone.current = false; }, [pageDone, pageIndex]);
  useEffect(() => { if (guidePlaying && pageDone) spokeAfterDone.current = true; }, [guidePlaying, pageDone]);
  useEffect(() => {
    // Not while a dialog is open (retelling, Shyraq's chat, a scene, the word sheet).
    if (!pageDone || finished || retellFor || finishStep || sceneOpen || shyraqOpen || talk || tricky || wallet || heroShop || guidePlaying) return;
    const page = pageIndexRef.current;
    const since = Date.now();
    // Never sooner than AUTO_TURN_MS after the page was done (as before), and when Shyraq spoke,
    // AUTO_TURN_AFTER_LINE_MS after his last word.
    const wait = Math.max(AUTO_TURN_MS - (since - (doneAt.current || since)), spokeAfterDone.current ? AUTO_TURN_AFTER_LINE_MS : 0);
    let timer = 0;
    const turn = () => {
      if (pageIndexRef.current !== page) return;
      // A promised praise that has not started yet (the page reward is still saving): wait for it.
      if ((praisePending.current === page || voiceInUse.current) && Date.now() - since < AUTO_TURN_WAIT_LIMIT_MS) {
        timer = window.setTimeout(turn, 250);
        return;
      }
      autoResume.current = page + 1 < pagesLenRef.current;
      nextPage();
    };
    timer = window.setTimeout(turn, wait);
    return () => clearTimeout(timer);
  }, [pageDone, finished, retellFor, finishStep, sceneOpen, shyraqOpen, talk, tricky, wallet, heroShop, guidePlaying]);
  useEffect(() => {
    if (!autoResume.current) return;
    autoResume.current = false;
    const timer = window.setTimeout(() => { if (!readerRef.current.isListening) startReading(); }, 700);
    return () => clearTimeout(timer);
  }, [pageIndex]);

  // The microphone has been allowed once this session: later starts need no tap.
  const micGranted = useRef(false);
  useEffect(() => { if (reader.isListening) micGranted.current = true; }, [reader.isListening]);

  function startReading() {
    activateGuide();
    stopGuide();
    setGuideMessage(null);
    setGuideError(false);
    reader.start();
  }

  const pronounceWord = useCallback(async (index: number) => {
    const text = wordPronunciation(words[index]);
    if (!text || !book || !speechServiceEnabled) return;
    activateGuide();
    setGuideError(false);
    setSpokenWord({ index, text, language: book.language });
    const playback = playGuide([{ language: book.language, text: narrationText(text, book.language, narrationStress), slow: true }]);
    const run = guideRun.current;
    const status = await playback;
    if (guideRun.current !== run) return;
    setSpokenWord(null);
    if (status === "unavailable") setGuideError(true);
  }, [activateGuide, book, playGuide, speechServiceEnabled, words, narrationStress]);

  const openGloss = useCallback((index: number, element: HTMLElement) => {
    const entry = glossIndex.get(glossaryKey(words[index] ?? ""));
    if (!entry) return;
    const { top, bottom, left, width } = element.getBoundingClientRect();
    setGloss({ index, word: words[index], entry, rect: { top, bottom, left, width } });
  }, [glossIndex, words]);
  const closeGloss = useCallback(() => setGloss(null), []);
  useEffect(() => setGloss(null), [pageIndex]);

  const hoverWord = useCallback((index: number) => {
    if (!voiceInUse.current && audioReady() && !readerRef.current.isStarting) void pronounceWord(index);
  }, [audioReady, pronounceWord]);

  const changeScene = useCallback((opened: boolean) => {
    setSceneOpen(opened);
    if (opened) readerRef.current.pause();
    stopGuide();
  }, [stopGuide]);

  const narrateScene = useCallback((language: Language, text: string, discovery = false) => {
    activateGuide();
    const audio: GuideAudio[] = [];
    if (discovery && guide.effects) audio.push({ effect: "discovery" });
    if (!discovery || guide.spoken) audio.push({ language, text });
    return playGuide(audio);
  }, [activateGuide, guide.effects, guide.spoken, playGuide]);

  const playShyraq = useCallback((parts: GuideAudio[], options?: { automatic?: boolean }) => {
    activateGuide();
    return playGuide(parts, options);
  }, [activateGuide, playGuide]);

  /** The word sheet records the child's voice itself: live reading lets go of the microphone first. */
  function openTricky(kind: "warmup" | "glossary") {
    reader.pause();
    stopGuide();
    setTricky(kind);
  }

  function showShyraq(open: boolean) {
    if (open) { activateGuide(); reader.pause(); }
    stopGuide();
    setShyraqOpen(open);
  }

  /**
   * Speech to speech: the bubble button opens the hands-free talk where the device can record,
   * the typed sheet elsewhere. The microphone is created here, inside the tap (Safari).
   */
  function openShyraq() {
    if (!canRecordClips) { showShyraq(true); return; }
    activateGuide();
    reader.pause();
    stopGuide();
    setTalk({ capture: VoiceCapture.begin() });
  }

  function closeTalk() {
    stopGuide();
    setTalk(null);
  }

  // Karaoke while Shyraq reads the page: one word lit at a time, toggled on the DOM so the
  // reading surface never re-renders.
  const narrated = useRef<HTMLElement | null>(null);
  const showNarrated = useCallback((index: number | null) => {
    narrated.current?.classList.remove("word-narrated");
    const el = index === null ? null : document.querySelector<HTMLElement>(`.reading-canvas [data-word-index="${index}"]`);
    el?.classList.add("word-narrated");
    narrated.current = el;
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  async function listenToPage() {
    if (!book) return;
    activateGuide();
    reader.pause();
    setGuideError(false);
    let offset = 0;
    const chunks = narrationChunks(pageContent).map(text => {
      const first = offset;
      offset += text.split(/\s+/).filter(Boolean).length;
      return { language: book.language, text: narrationText(text, book.language, narrationStress), patient: true, follow: (word: number) => showNarrated(first + word) };
    });
    const result = await playGuide([
      ...chunks,
      ...(guide.spoken ? [{ language: guideLanguage, line: "turn" } as const] : []),
    ]);
    showNarrated(null);
    if (result === "unavailable") setGuideError(true);
    if (result === "played") {
      readerRef.current.seek(0);
      setPageDone(false);
      window.scrollTo({ top: 0, behavior: "instant" });
      // "Your turn": the microphone opens by itself once it has been allowed in this session,
      // so a child never has to find the button again after listening. The line is set after
      // startReading, which clears the previous message, so the child still sees it while listening.
      if (micGranted.current) startReading();
      setGuideMessage("turn");
    }
  }

  function forward() {
    if (pageDone) { nextPage(); return; }
    stopGuide();
    reader.pause();
    advancingManually.current = true;
    reader.skipPage();
  }

  // Промах обрывает серию и снимает звезду. Каждый новый промах (слово или попытка) считается один раз.
  useEffect(() => {
    if (!reader.issue) return;
    pageMisses.current += 1;
    combo.reset();
  }, [reader.issue?.index, reader.issue?.attempts, combo]);

  useEffect(() => {
    if (cheer === null) return;
    const timer = window.setTimeout(() => setCheer(null), 2800);
    // The streak is celebrated on screen only. Saying it aloud closed the microphone in the middle
    // of reading, so the words the child read meanwhile were lost.
    return () => clearTimeout(timer);
  }, [cheer]);

  useEffect(() => {
    if (!guide.spoken || !reader.isListening || guidePlaying || sceneOpen || shyraqOpen || talk || retellFor || finishStep || practiceIndex !== null) return;
    const index = reader.getCursor();
    const repeat = reader.issue && reader.issue.attempts >= 2 ? reader.issue : null;
    // Shyraq speaks again at the third attempt with "don't give up", not only once per word.
    const key = [pageIndex, index, repeat ? "retry" + Math.min(repeat.attempts, 3) : "idle"].join("/");
    if (autoHints.current.has(key) || index >= words.length) return;
    const timer = window.setTimeout(() => {
      if (readerRef.current.getCursor() !== index || document.hidden) return;
      autoHints.current.add(key);
      if (!repeat) setGuideMessage("idle");
      const parts: GuideAudio[] = repeat
        ? [repeat.attempts >= 3 || guideLanguage !== book?.language
          ? { language: guideLanguage, text: stuckLine(guideLanguage, repeat.attempts, repeat.index) }
          : { language: guideLanguage, line: "retry" }]
        : [{ language: guideLanguage, line: "idle" }];
      if (repeat && book) parts.push({ language: book.language, text: wordPronunciation(repeat.word), slow: true });
      void playGuide(parts, { automatic: true });
      // Wait until the child has stopped trying: each new attempt restarts this timer, so Shyraq
      // never talks (and closes the microphone) while the child is still reading the word.
    }, repeat ? 2800 : 9200);
    return () => clearTimeout(timer);
  }, [reader.isListening, reader.currentIndex, reader.issue, reader.getCursor, guide.spoken, guideLanguage,
    guidePlaying, playGuide, pageIndex, sceneOpen, shyraqOpen, talk, retellFor, finishStep, practiceIndex, book, words.length]);

  useEffect(() => {
    return () => {
      guideRun.current++;
      clearTimeout(releaseInput.current);
    };
  }, []);

  // Stop the mic once the book is finished.
  useEffect(() => {
    if (finished) readerRef.current.pause();
  }, [finished]);

  // Closing a book at a retelling or quiz can leave a bookmark just past the last word.
  // Restore that checkpoint without asking the reader to repeat the page or awarding it twice.
  const restorePosition = useCallback((index: number) => {
    const page = pageIndexRef.current;
    let chunkStart = 0;
    for (const mark of retellMarksRef.current) if (mark < page) chunkStart = Math.max(chunkStart, mark + 1);
    lastRetellPageRef.current = chunkStart;
    positions.current.set(page, index);
    readerRef.current.seek(index);
    if (wordsLenRef.current && index >= wordsLenRef.current) handlePageComplete(false);
  }, [handlePageComplete]);

  useEffect(() => {
    if (restoreRef.current && words.length > 0) {
      const {wordIndex} = restoreRef.current;
      restoreRef.current = null;
      restorePosition(wordIndex);
    }
  }, [words, restorePosition]);

  useEffect(() => {
    const suspend = () => {
      readerRef.current.pause();
      stopGuide();
      if (readyToSave.current) void persist(latestSnapRef.current, true);
    };
    const hide = () => { if (document.hidden) suspend(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", suspend);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", suspend);
    };
  }, [persist, stopGuide]);

  if (loadError) return <main className="world-shell max-w-xl py-10 space-y-4">
    <h1 className="text-2xl font-bold">Не удалось открыть книгу</h1><p role="alert">{loadError}</p>
    <button className="world-primary" onClick={() => setRetry(n => n + 1)}>Попробовать снова</button>
    <a className="world-secondary" href="/profiles">Выбрать читателя</a>
    <a className="bar-link underline" href={transferLink(location.pathname + location.search)}>Перенести прежний гостевой профиль</a>
  </main>;
  if (!book || !profile || !sessionId) {
    return (
      <div className="min-h-dvh flex items-center justify-center text-slate-400">
        Загрузка…
      </div>
    );
  }

  // The reading controls speak the book's language: a Kazakh book gets a Kazakh menu.
  const ui = book.language === "kk" ? {
    continue: "Оқуды жалғастыру", read: "Дауыстап оқу", device: "Құрылғыда оқу", preparing: "Тіл дайындалуда…", mic: "Микрофон қосылуда…",
    listen: "Бетті тыңдау", prev: "Алдыңғы бет", next: "Келесі бет", finish: "Кітапты аяқтау", unchecked: "Тексерусіз әрі қарай",
    voiceDown: "Дыбыстау әзірге қолжетімсіз. Оқуды жалғастыра бер.", listening: "Тыңдап тұрмын", listeningDevice: "Құрылғыда тыңдап тұрмын",
    skip: "Өткізу", pause: "Үзіліс", words: "Сөздер", wordsTitle: "Қиын сөздер сөздігі", sounds: "Дыбыстар",
    soundsTitle: "Сөздің айтылуын тексеру", stop: "Кідіріс", stopTitle: "Тоқтап, кейін жалғастыру", cancel: "Болдырмау",
    pages: "Кітап беттері", controls: "Оқуды басқару",
    go: "Әрі қарай", wellDone: "Жарайсың", bookRead: "оқылды", wordsRead: "сөз", coins: "тиын", pace: "сөз/мин", stars: "жұлдыз",
    streak: "күн қатарынан", quizAll: "Барлық жауап дұрыс", quiz: "Сұрақтар", practise: "Осы сөздерді жаттықтыр", clean: "Бірде-бір қиын сөз жоқ. Сен нағыз чемпионсың!",
    share: "Бөлісу", review: "Оқуды талдау", result: "Оқу нәтижесі",
  } : {
    continue: "Продолжить чтение", read: "Читать вслух", device: "Читать на устройстве", preparing: "Готовим язык…", mic: "Включаем микрофон…",
    listen: "Послушать страницу", prev: "Предыдущая страница", next: "Следующая страница", finish: "Закончить книгу", unchecked: "Дальше без проверки",
    voiceDown: "Озвучка пока недоступна. Можно продолжить читать.", listening: "Слушаю", listeningDevice: "Слушаю на устройстве",
    skip: "Пропустить", pause: "Пауза", words: "Слова", wordsTitle: "Словарик трудных слов", sounds: "Звуки",
    soundsTitle: "Проверить произношение слова", stop: "Пауза", stopTitle: "Остановиться и продолжить позже", cancel: "Отмена",
    pages: "Страницы книги", controls: "Управление чтением",
    go: "Дальше", wellDone: "Молодец", bookRead: "прочитана", wordsRead: "слов", coins: "монет", pace: "слов/мин", stars: "звёзд",
    streak: "подряд", quizAll: "Все ответы верные", quiz: "Вопросы", practise: "Потренируй эти слова", clean: "Ни одного трудного слова. Ты читаешь как настоящий чемпион!",
    share: "Поделиться", review: "Разбор чтения", result: "Результат чтения",
  };
  const progressPct = finished ? 100 : positionPercent(pageOffsets, pageIndex, restoreRef.current?.wordIndex ?? reader.currentIndex);
  let startLabel = reader.wordsRead > 0 || baseMsRef.current > 0 ? ui.continue : ui.read;
  if (reader.engine === "device") startLabel = ui.device;
  if (reader.isStarting) startLabel = reader.deviceStage === "model" ? ui.preparing : ui.mic;
  const practiceLabel = ui.soundsTitle;
  const issueIndex = reader.issue?.index;
  const openPractice = () => setPracticeIndex(reader.getCursor());

  const resume = (fromSaved: boolean) => {
    if (!resumePrompt) return;
    readyToSave.current = true;
    if (fromSaved) {
      baseMsRef.current = resumePrompt.durationMs;
      baseWordsRef.current = resumePrompt.wordsRead;
      restoreRef.current = { wordIndex: resumePrompt.wordIndex };
      if (resumePrompt.page !== pageIndex) {
        setPageIndex(resumePrompt.page);
      } else {
        restoreRef.current = null;
        restorePosition(resumePrompt.wordIndex);
      }
    } else {
      baseWordsRef.current = resumePrompt.wordsRead;
      baseMsRef.current = resumePrompt.durationMs;
      setPageIndex(0);
      readerRef.current.seek(0);
    }
    setResumePrompt(null);
  };

  const stopAndExit = async () => {
    if (savingExit) return;
    setSavingExit(true);
    readerRef.current.pause();
    stopGuide();
    if (!await persist(latestSnapRef.current, true)) {
      setSavingExit(false); toast({ title: "Закладка не сохранилась. Проверь соединение и нажми «Отложить» ещё раз." }); return;
    }
    navigate(`/library?profile=${profileId}`);
  };

  return (
    <IllustrationAgeProvider value={readerIllustrationBand(profile.age)}>
    {/* Stage the focus: while the child reads (or Shyraq speaks) the surroundings step back a little.
        Both flags change on start/stop only, never per speech event. */}
    <div className="reader-shell min-h-dvh flex flex-col" onPointerDownCapture={speechServiceEnabled ? activateGuide : undefined}
      data-focus={reader.isListening ? "reading" : guidePlaying ? "guide" : undefined}>
      {/* Header — updates ≤1×/sec, cheap */}
      <header className="reader-toolbar sticky z-20 px-4 pt-3 pb-2.5">
        <div className="reader-topline">
          <BackButton onClick={stopAndExit} />
          <div className="reader-book">
            <h1 lang={book.language}>{book.title}</h1>
            <p>{book.readingCategory === "reference" && "Справочный текст · "}Страница {pageIndex + 1} из {book.pages.length}
              {source && <> · <button type="button" className="reader-credit" onClick={() => setShowSource(true)}>Источник</button></>}</p>
          </div>
          <div className="type-controls" role="group" aria-label="Размер текста">
            <button type="button" disabled={fontSizePx <= TYPE_MIN} onClick={() => adjustType(-2)} aria-label="Меньше" title="Уменьшить текст">
              <span aria-hidden="true">A</span><Minus size={11} aria-hidden="true" />
            </button>
            <output aria-label="Размер шрифта" aria-live="polite">{fontSizePx}<span className="sr-only"> пикселей</span></output>
            <button type="button" disabled={fontSizePx >= TYPE_MAX} onClick={() => adjustType(2)} aria-label="Больше" title="Увеличить текст">
              <span aria-hidden="true">A</span><Plus size={12} aria-hidden="true" />
            </button>
          </div>
          <ThemeToggle />
        </div>
        <div className="reader-meter">
          <div className="reader-meter-stats">
            <span className="meter-caption"><strong>{progressPct}%</strong><span className="meter-qualifier"> прочитано</span></span>
            <span>{fmtClock(baseMsRef.current + reader.elapsedMs)} · {reader.wpm} сл/мин</span>
            <CoinCounter coins={coins} />
          </div>
          <div role="progressbar" aria-label="Прочитано" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPct} aria-valuetext={progressPct + "%, страница " + (pageIndex + 1) + " из " + book.pages.length} className="reader-progress">
            <div data-empty={progressPct === 0} style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      </header>

      <div className="reader-body">
      <main className="reader-page flex-1">
        {!finished && (missionActive(firstRun) || missionDone?.page === pageIndex) && <p className="mission-chip" role="status"
          lang={guideLanguage} data-done={missionDone?.page === pageIndex ? "true" : undefined}>
          <Flag size={18} strokeWidth={2.6} aria-hidden="true" />
          <span>{missionDone?.page === pageIndex ? MISSION[guideLanguage].done(missionDone.coins)
            : MISSION[guideLanguage].chip(missionReward(spokenCount, earnedToday(profile, localDay()), readerWordValue(profile.age)))}</span>
        </p>}
        <ReadingSurface key={`text-${pageIndex}`} language={book.language} words={words} paragraphSizes={paragraphSizes}
          registerWordEl={reader.registerWordEl} fontSizePx={fontSizePx} spokenIndex={spokenWord?.index ?? null}
          onWord={speechServiceEnabled && !finished ? pronounceWord : undefined}
          syllables={syllablesOn} glossary={glossKeys} onGloss={glossKeys.size ? openGloss : undefined} band={band}
          onHoverWord={speechServiceEnabled && !finished && !sceneOpen && !shyraqOpen && !talk && !retellFor && !finishStep && !resumePrompt && practiceIndex === null ? hoverWord : undefined} />
        {gloss && <GlossaryBubble target={gloss} language={book.language} playing={guidePlaying} close={closeGloss}
          listen={speechServiceEnabled ? () => { reader.pause(); void playShyraq([{ language: book.language, text: narrationText(glossarySpeech(gloss.word, gloss.entry, book.language), book.language, narrationStress) }]); } : undefined} />}
        {illustrations[pageIndex] && <StoryScene key={`art-${pageIndex}`} picture={illustrations[pageIndex]}
          onExplore={changeScene} playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel}
          narrate={speechServiceEnabled ? narrateScene : undefined} stop={stopGuide} />}
      </main>

      {/* Controls */}
      {!finished && <footer className="reader-controls z-20" aria-label={ui.controls}
        data-stay-visible={reader.isListening || pageDone}>
        <ReadingGuide language={guideLanguage} listening={reader.isListening} playing={guidePlaying}
          issue={reader.issue} hint={reader.listeningHint} message={guideMessage} cheer={cheer} combo={combo}
          spokenWord={spokenWord} saying={saying} subscribeVoiceLevel={subscribeVoiceLevel}
          listenWord={speechServiceEnabled && issueIndex !== undefined ? () => void pronounceWord(issueIndex) : undefined}
          chat={speechServiceEnabled ? { label: canRecordClips ? talkLines[book.language].title : shyraqCopy[book.language].open, open: openShyraq } : undefined}
          stop={stopGuide} />
        <PageRewards language={book.language} subscribe={reader.subscribeCursor} getVerified={getVerifiedOnPage}
          wordCount={spokenCount} done={pageDone} earned={pageAward?.page === pageIndex ? pageAward.coins : 0}
          saving={pendingRewardPage === pageIndex} combo={combo}
          stars={stars?.page === pageIndex ? stars.count : null} />
        <nav className="reader-page-nav" aria-label={ui.pages}>
          <button type="button" className="reader-bookmark reader-page-arrow" disabled={pageIndex === 0}
            aria-label={ui.prev} title={ui.prev} onClick={() => movePage(pageIndex - 1)}>
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <button type="button" className="reader-bookmark reader-listen-page"
            disabled={guidePlaying || !speechServiceEnabled} onClick={() => void listenToPage()}>
            <Volume2 size={19} aria-hidden="true" />{ui.listen}
          </button>
          <button type="button" className="reader-bookmark reader-page-arrow" data-ready={pageDone}
            aria-label={pageIndex === book.pages.length - 1 ? ui.finish : pageDone ? ui.next : ui.unchecked}
            title={pageDone ? ui.next : ui.unchecked} onClick={forward}>
            <ChevronRight size={22} aria-hidden="true" />
          </button>
        </nav>
        {guideError && <p role="status" className="reader-compatibility">{ui.voiceDown}</p>}
        <div className={reader.isListening ? "reader-live" : "reader-paused"}>
          {reader.isListening ? (
            <div className="reader-live-row">
              <div className="reader-live-prompt">
                <span className="reader-live-dot" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="eyebrow" role="status">{reader.engine === "device" ? ui.listeningDevice : ui.listening}
                    <span className="reader-mic-level" aria-hidden="true"><i /><i /><i /><i /><i /></span></p>
                  <CurrentWord words={words} subscribeCursor={reader.subscribeCursor} />
                </div>
              </div>
              <div className="reader-live-actions">
                <button className="btn-ghost reader-skip" onClick={reader.skipWord}>
                  {ui.skip} <SkipForward size={16} strokeWidth={2.2} aria-hidden="true" />
                </button>
                <button className="reader-pause" aria-label={ui.pause} title={ui.pause} onClick={reader.pause}>
                  <Pause size={18} strokeWidth={2.3} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : pageDone ? (
            // The page is done: one big button to go on (it also turns by itself after the praise).
            <button type="button" className="btn-primary reader-go" onClick={forward}>
              {ui.go}<ChevronRight size={24} strokeWidth={2.6} aria-hidden="true" />
            </button>
          ) : (<>
            <button className="btn-primary reader-go" onClick={startReading}
              disabled={!reader.isSupported || reader.isStarting || guidePlaying}>
              <Mic size={24} strokeWidth={2.4} aria-hidden="true" />{startLabel}
            </button>
            {pageIndex === 0 && trickyWords.length >= 2 && <button type="button" className="warmup-offer"
              onClick={() => { openTricky("warmup"); }}>
              <Flame size={18} aria-hidden="true" />
              <span><strong>{guideLanguage === "kk" ? "Жаттығу" : guideLanguage === "en" ? "Warm-up" : "Разминка"}</strong>
                {guideLanguage === "kk" ? `: ${Math.min(3, trickyWords.length)} қиын сөз` : guideLanguage === "en" ? `: ${Math.min(3, trickyWords.length)} tricky words` : `: ${Math.min(3, trickyWords.length)} ${Math.min(3, trickyWords.length) === 2 || Math.min(3, trickyWords.length) === 3 ? "трудных слова" : "трудных слов"}`}</span>
            </button>}
          </>)}

          {reader.isListening && reader.useDevice && <button className="reader-bookmark" onClick={reader.useDevice}>Курсор стоит? Читать на устройстве</button>}
          {reader.isStarting && <button type="button" className="reader-bookmark" onClick={reader.pause}>{ui.cancel}</button>}
          {reader.deviceStage === "model" && <p className="reader-compatibility" role="status">
            При первом запуске загрузится язык книги, около {reader.deviceDownloadMB} МБ. Голос обрабатывается на устройстве.
          </p>}
          {!reader.isStarting && !reader.isListening && <div className="reader-paused-actions">
            {trickyWords.length > 0 && <button className="reader-bookmark reader-tile" data-tone="words" aria-label={ui.wordsTitle} title={ui.wordsTitle}
              onClick={() => { openTricky("glossary"); }}>
              <BookA size={24} aria-hidden="true" /><span>{ui.words}</span>
            </button>}
            {canRecordClips && !pageDone && <button className="reader-bookmark reader-tile" data-tone="sounds" disabled={guidePlaying} aria-label={practiceLabel} title={practiceLabel} onClick={openPractice}>
              <Ear size={24} aria-hidden="true" /><span>{ui.sounds}</span>
            </button>}
            <button className="reader-bookmark reader-tile" aria-label={ui.stopTitle} title={ui.stopTitle} onClick={stopAndExit} disabled={savingExit}>
              <Bookmark size={24} aria-hidden="true" /><span>{ui.stop}</span>
            </button>
            <GuideSettingsButton language={book.language} />
          </div>}

          {reader.isListening && !reader.issue && reader.listeningHint && <p className="reader-live-hint" role="status">{reader.listeningHint}</p>}
          {reader.speechError && <p role="alert" className="reader-compatibility">{reader.speechError}</p>}
          {!reader.isSupported && (
            <p className="reader-compatibility">
              Это окно не даёт Bookser доступ к чтению с микрофоном. Открой книгу в Safari или Chrome с разрешённым микрофоном.
            </p>
          )}
          {(!reader.isSupported || reader.speechError) && !reader.isStarting && !reader.isListening && (
            <button className="reader-manual-step" onClick={reader.skipWord}>Следующее слово без проверки</button>
          )}
        </div>
      </footer>}
      {!finished && !reader.isListening && !reader.isStarting && !tricky && !talk && !shyraqOpen && !retellFor && !resumePrompt && (
        <FloatingGo watch={`${pageIndex}/${pageDone}/${trickyWords.length}`}
          label={pageDone ? ui.go : startLabel} onClick={pageDone ? forward : startReading}
          disabled={pageDone ? false : (!reader.isSupported || guidePlaying)}>
          {pageDone ? <>{ui.go}<ChevronRight size={24} strokeWidth={2.6} aria-hidden="true" /></>
            : <><Mic size={24} strokeWidth={2.4} aria-hidden="true" />{startLabel}</>}
        </FloatingGo>
      )}
      </div>

      {tricky && book && !resumePrompt && <TrickyWordsSheet language={book.language} guideLanguage={guideLanguage}
        words={tricky === "warmup" ? trickyWords.slice(0, 3) : trickyWords} glossary={tricky === "glossary"} autoSpeak={guide.spoken}
        canRecord={canRecordClips} profileId={profileId} playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel}
        play={(parts, options) => { activateGuide(); return playGuide(parts, options); }} close={() => { stopGuide(); setTricky(null); }} />}

      {talk && <ShyraqTalk language={book.language} capture={talk.capture} profileId={profileId}
        voice={{ activate: activateGuide, speak: speakGuide, prepare: prepareGuide, stop: stopGuideAudio, subscribeVoiceLevel }}
        context={{ title: book.title, page: pageContent, word: wordPronunciation(words[reader.getCursor()]), words: trickyWords.map(w => w.word),
          scene: illustrations[pageIndex]?.art?.kind !== "initial" && illustrations[pageIndex]?.art?.language === book.language
            ? illustrations[pageIndex].art.alt : undefined }}
        readPage={() => { closeTalk(); void listenToPage(); }} close={closeTalk} />}

      {shyraqOpen && <ShyraqDialog language={book.language} profileId={canRecordClips ? profileId : ""}
        title={book.title} page={pageContent}
        word={wordPronunciation(words[reader.getCursor()])}
        scene={illustrations[pageIndex]?.art?.kind !== "initial" && illustrations[pageIndex]?.art?.language === book.language
          ? illustrations[pageIndex].art.alt : undefined}
        playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel} play={playShyraq}
        readPage={() => { showShyraq(false); void listenToPage(); }} close={() => showShyraq(false)} />}

      {canRecordClips && user && practiceIndex !== null && words[practiceIndex] && (
        <PronunciationSheet key={[profileId,bookId,pageIndex,practiceIndex].join("/")} word={words[practiceIndex]} language={book.language}
          uid={user.uid} profileId={profileId} sessionId={sessionId}
          onClose={() => setPracticeIndex(null)} onMatch={ms => {
            if (reader.getCursor() === practiceIndex) reader.acceptPractice(ms);
            setPracticeIndex(null);
          }} />
      )}
      {/* READ-09: resume dialog */}
      {resumePrompt && (
        <RoomSheet title="Продолжить чтение?" onClose={stopAndExit} className="small-sheet text-center space-y-4">
            <div className="resume-cover"><BookJacket book={book} sizes="224px" /></div>
            <h2 className="font-display font-extrabold text-2xl text-ink dark:text-white" lang={book.language}>{book.title}</h2>
            <p className="text-sm text-ink-soft dark:text-ink-faint">
              Ты остановился на{" "}
              <span className="text-brand-500 font-extrabold">
                {positionPercent(pageOffsets, resumePrompt.page, resumePrompt.wordIndex)}%
              </span>{" "}
              книги
            </p>
            <div className="rounded-2xl bg-black/[0.03] dark:bg-white/5 p-4 grid grid-cols-2 gap-2">
              <div>
                <p className="font-display font-extrabold text-2xl text-ink dark:text-white">{resumePrompt.wordsRead}</p>
                <p className="text-xs text-ink-faint">слов прочитано</p>
              </div>
              <div>
                <p className="font-display font-extrabold text-2xl text-ink dark:text-white">{fmtClock(resumePrompt.durationMs)}</p>
                <p className="text-xs text-ink-faint">времени</p>
              </div>
            </div>
            <button className="btn-primary w-full" onClick={() => resume(true)}>Продолжить</button>
            <button className="btn-ghost w-full" onClick={() => resume(false)}><RotateCcw className="w-4 h-4 inline -mt-0.5 mr-1.5" strokeWidth={2.4} />Начать сначала</button>
        </RoomSheet>
      )}

      {/* Пересказ checkpoint after each chunk of pages */}
      {retellFor && book && (
        <RetellDialog
          open
          device={reader.device}
          engine={reader.engine}
          chunkText={book.pages.slice(retellFor.from, retellFor.to + 1).join("\n\n")}
          language={book.language}
          playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel} play={playShyraq} stopAudio={stopGuide}
          voiceProfile={canRecordClips ? profileId : undefined}
          speak={speechServiceEnabled} title={book.title} age={profile?.age ?? 7} onGraded={keepRetell}
          onContinue={() => {
            setRetellFor(null);
            movePage(Math.min(pageIndex + 1, book.pages.length - 1));
          }}
        />
      )}

      {/* The end of the book: retell the whole story, then Shyraq's questions (who? what? how?) */}
      {finishStep === "retell" && book && (
        <RetellDialog
          open mode="book"
          device={reader.device}
          engine={reader.engine}
          chunkText={book.pages.join("\n\n")}
          language={book.language}
          playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel} play={playShyraq} stopAudio={stopGuide}
          voiceProfile={canRecordClips ? profileId : undefined}
          speak={speechServiceEnabled} title={book.title} age={profile?.age ?? 7} onGraded={keepRetell}
          onContinue={() => setFinishStep("questions")}
        />
      )}
      {finishStep === "questions" && book && (
        <ShyraqQuestions
          language={book.language} title={book.title} age={profile?.age ?? 7} text={book.pages.join("\n\n")}
          device={reader.device} engine={reader.engine} voiceProfile={canRecordClips ? profileId : undefined}
          speak={speechServiceEnabled} playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel} play={playShyraq} stopAudio={stopGuide}
          onFinished={finalizeBook}
        />
      )}

      {showSource && source && <RoomSheet title="Источник" onClose={() => setShowSource(false)} className="small-sheet space-y-3 source-sheet">
        <h2 className="font-display font-extrabold text-xl text-ink dark:text-white" lang={book.language}>{book.title}</h2>
        <p>{source.attribution}</p>
        <p className="text-sm text-ink-faint">Лицензия: {LICENSE_NAME[source.license] ?? source.license}{source.licenseUrl ? ` (${source.licenseUrl})` : ""}</p>
        {source.url && <p className="text-sm text-ink-faint">Источник: <span translate="no">{source.url}</span></p>}
        <p className="text-sm text-ink-faint">Все источники библиотеки собраны на странице «Источники и лицензии» в кабинете родителя.</p>
        <button type="button" className="btn-primary w-full" onClick={() => setShowSource(false)}>Понятно</button>
      </RoomSheet>}
      {completionSave !== "idle" && <RoomSheet title="Результат чтения" className="small-sheet space-y-4">
        {completionSave === "saving" ? <p role="status">Сохраняем книгу и ответы…</p> : <>
          <p role="alert">Не удалось сохранить результат. Проверь соединение. Ответы можно отправить ещё раз.</p>
          <button className="world-primary" onClick={() => finalizeBook(quizResult ?? undefined)}>Повторить сохранение</button>
        </>}
      </RoomSheet>}

      {wallet && !finished && <aside className="wallet-bubble" aria-label={WALLET[guideLanguage].line} lang={guideLanguage}>
        <span className="wallet-bubble-art" aria-hidden="true">
          <ShyraqAvatar subscribeVoiceLevel={subscribeVoiceLevel} playing={guidePlaying} mood="celebrate" />
        </span>
        <div className="wallet-bubble-copy">
          <p><Coins size={18} aria-hidden="true" />{WALLET[guideLanguage].line}</p>
          <div className="wallet-bubble-actions">
            <button type="button" className="btn-primary" onClick={() => {
              reader.pause(); stopGuide(); setWallet(false); setHeroShop(true);
            }}>{WALLET[guideLanguage].show}</button>
            <button type="button" className="btn-ghost" onClick={() => { stopGuide(); setWallet(false); }}>{WALLET[guideLanguage].ok}</button>
          </div>
        </div>
      </aside>}
      {/* Mounted on open: the shop keeps its own coin count from the moment it mounts. */}
      {user && heroShop && <AvatarShop open uid={user.uid} profile={{ ...profile, coins }} language={guideLanguage}
        onClose={() => setHeroShop(false)}
        onChanged={(avatar, purchase) => {
          setProfile(current => current && (purchase
            ? { ...current, avatar, coins: purchase.coins, unlockedAvatars: Array.from(new Set([...(current.unlockedAvatars ?? []), purchase.id])) }
            : { ...current, avatar }));
          if (purchase) { coinsRef.current = purchase.coins; setCoins(purchase.coins); }
        }} />}
      {pageAward?.page === pageIndex && <PageCoins origins={pageAward.origins} event={pageAward.event} />}
      {!finished && <CoinBurst event={coinBurst} />}

      <CardReveal
        card={wonCard}
        language={book?.language ?? "ru"}
        onClose={() => setWonCard(null)}
      />

      {finished && !wonCard && (
        <>
          <Fireworks />
          <RoomSheet title={`${ui.wellDone}, ${profile.name}!`} className="small-sheet finish-sheet">
            {/* Shyraq says it himself, in his bubble; the coins are the big number; one button to go on. */}
            <section className="shyraq-says finish-says" aria-label={ui.result}>
              <span className="shyraq-says-art" aria-hidden="true">
                <ShyraqAvatar subscribeVoiceLevel={subscribeVoiceLevel} playing={guidePlaying} mood="celebrate" />
              </span>
              <div className="shyraq-says-bubble">
                <h2 lang={book.language}>{ui.wellDone}, {profile.name}!</h2>
                <p lang={book.language}>«{book.title}» {ui.bookRead}: {savedWordsRef.current} {ui.wordsRead}</p>
              </div>
            </section>

            <div className="finish-coins" role="status">
              <CoinBurst event={coinBurst} inline />
              <BookserIcon value="coins" size={44} />
              <strong>+{awardInfo?.coins ?? 0}</strong>
              <span>{ui.coins}</span>
            </div>

            <ul className="finish-chips" aria-label={ui.review}>
              <li><Star size={18} aria-hidden="true" /><b>{[...bookStars.current.values()].reduce((a, b) => a + b, 0)}</b> / {book.pages.length * 3} {ui.stars}</li>
              <li><BookserIcon value="pace" size={20} /><b>{reader.wpm || latestSnapRef.current.wpm || "—"}</b> {ui.pace}</li>
              {streakInfo && streakInfo.grew && streakInfo.streak > 1 &&
                <li data-tone="flame"><BookserIcon value="🔥" size={20} /><b>{streakInfo.streak}</b> {book.language === "kk" ? ui.streak : `${streakPlural(streakInfo.streak)} ${ui.streak}`}</li>}
              {missionDone && <li data-tone="flame" className="finish-mission" lang={guideLanguage}><Flag size={18} aria-hidden="true" /><b>{MISSION[guideLanguage].finished}</b></li>}
              {quizResult && <li data-tone={quizResult.correct === quizResult.total ? "good" : undefined}>
                {quizResult.correct === quizResult.total ? ui.quizAll : ui.quiz}: <b>{quizResult.correct}</b> / {quizResult.total}
              </li>}
            </ul>

            {latestSnapRef.current.struggledWords.length > 0 && <div className="finish-review-words">
              <strong>{ui.practise}</strong>
              <div>{latestSnapRef.current.struggledWords.slice(0, 6).map(word => (
                <button key={word} type="button" lang={book.language} disabled={!speechServiceEnabled || guidePlaying}
                  onClick={() => { activateGuide(); void playGuide([{ language: book.language, text: word, slow: true }]); }}>
                  <Volume2 size={14} aria-hidden="true" />{word}
                </button>))}
              </div>
            </div>}

            {/* If the award was reduced, the child is told why; otherwise it looks like a bug. */}
            {awardInfo && awardInfo.reason !== "full" && awardInfo.reason !== "none" && (
              <p className="finish-note">{AWARD_EXPLANATION[awardInfo.reason][(book?.language ?? "ru") as "ru" | "kk" | "en"]}</p>
            )}

            <button className="btn-primary reader-go finish-go" onClick={() => navigate(`/library?profile=${profileId}`)}>
              {ui.go} <ChevronRight size={26} strokeWidth={2.6} aria-hidden="true" />
            </button>
            <button type="button" className="bar-link finish-share" onClick={() => void shareResult()}>
              <Share2 size={16} strokeWidth={2.4} aria-hidden="true" />{ui.share}
            </button>
          </RoomSheet>
        </>
      )}
    </div>
    </IllustrationAgeProvider>
  );
}

function streakPlural(n: number): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "день";
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return "дня";
  return "дней";
}
