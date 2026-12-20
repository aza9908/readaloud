import { readingLight } from "@/shyrak/progress";
import { levelNotice } from "@/shyrak/flameGifts";
import { shyrakShell } from "@/lib/shell";
import { useIsWideScreen } from "@/hooks/useIsWideScreen";
import { ShyrakReaderLayout, type ShyrakReaderProps } from "@/shyrak/ReaderLayout";
import { respectManualScroll, revealWord } from "@/lib/readerViewport";
import { resumeWord } from "@/lib/readingEdition";
import { readerIllustrationBand } from "@/lib/ageIllustrations";
import { IllustrationAgeProvider } from "@/components/IllustrationAge";
import { BookJacket } from "@/components/BookJacket";
import { FloatingGo } from "@/components/FloatingGo";
import { BookserIcon } from "@/components/BookserIcon";
import { lazy, Suspense, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import type { QuizScore } from "@/lib/types";
import { canUseGradeFour, retellCheckpoints, skillsCopy } from "@/lib/literacy";
import { ReaderHeader } from "@/components/ReaderHeader";
import { useToast } from "@/components/Toast";
import { CurrentWord } from "@/components/CurrentWord";
import { useGuideVoice, type GuideAudio } from "@/hooks/useGuideVoice";
import { GuideSettingsButton, useGuidePreferences } from "@/components/GuidePreferences";
import { ReadingGuide } from "@/components/ReadingGuide";
import { createComboStore, pageStars } from "@/lib/readingCombo";
import { coachLine, MISSION, stuckLine, WALLET } from "@/lib/shyraqLines";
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
import { RoomSheet } from "@/components/RoomControls";
import { ChevronLeft, ChevronRight, Bookmark, Ear, Mic, Pause, SkipForward, RotateCcw, Share2, Volume2, Star, Flame, BookA, Flag, Coins } from "lucide-react";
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
import { ShyraqQuestions, type ChapterResult } from "@/components/ShyraqQuestions";
import type { RetellGrade } from "@/lib/retell";
import { bookSource, LICENSE_NAME } from "@/lib/bookCredits";
import { readerTypeSize, saveReaderTypeSize } from "@/lib/readerSettings";
import { bookStressFor, glossarySpeech } from "@/lib/glossary";
import { useWordMeaning } from "@/hooks/useWordMeaning";
import { tappedPronunciation } from "@/lib/practicePronunciation";
import { bookStressTable, narrationText } from "@/lib/narrationStress";
import { GlossaryBubble } from "@/components/GlossaryBubble";
import { LOAD_COPY, READER_COPY, engineText } from "@/lib/readerCopy";
import { BADGE_COPY } from "@/lib/childCopy";

const AUTOSAVE_MS = 15_000; // READ-10

const ModoPractice = lazy(() => import("@/components/ModoPractice"));

const ReadingSurface = memo(function ReadingSurface({ language, guideLanguage, words, paragraphSizes, registerWordEl, fontSizePx, onWord, onHoverWord, spokenIndex, glossary, onGloss, band }: {
  language: Book["language"];
  guideLanguage: Language;
  words: string[];
  paragraphSizes: number[];
  registerWordEl: (index: number, el: HTMLElement | null) => void;
  fontSizePx: number;
  onWord?: (index: number) => void;
  onHoverWord?: (index: number) => void;
  spokenIndex: number | null;
  glossary: ReadonlySet<string>;
  onGloss?: (index: number, element: HTMLElement) => void;
  band?: string;
}) {
  return <div className="reading-canvas" lang={language} data-band={band}>
    <KaraokeText words={words} paragraphSizes={paragraphSizes} registerWordEl={registerWordEl} language={language} guideLanguage={guideLanguage}
      fontSizePx={fontSizePx} onWord={onWord} onHoverWord={onHoverWord} spokenIndex={spokenIndex}
      glossary={glossary} onGloss={onGloss} />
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

  useEffect(respectManualScroll, [bookId, profileId]);
  useEffect(() => { window.scrollTo(0, 0); }, [bookId, profileId]);

  const [loadError, setLoadError] = useState<"" | "link" | "missing" | "network">("");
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
  // Bigger letters for the youngest bands; the child's text size is kept per band.
  const [fontSizePx, setFontSizePx] = useState(() => readerTypeSize(deviceStore(), profileId, "8-9"));
  // The campfire reader on a wide screen shows the child's chosen size half as large again (≈40 px at 1470 px).
  const wideScene = useIsWideScreen() && shyrakShell;
  const shownFontPx = wideScene ? Math.round(fontSizePx * 1.5) : fontSizePx;
  useEffect(() => { if (band) setFontSizePx(readerTypeSize(deviceStore(), profileId, band)); }, [profileId, band]);
  function adjustType(delta: number) {
    setFontSizePx(saveReaderTypeSize(deviceStore(), profileId, band ?? "8-9", fontSizePx + delta));
  }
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
  const [chapters, setChapters] = useState<ChapterResult[]>([]);
  const [practice, setPractice] = useState(false);
  const [retellFor, setRetellFor] = useState<{ from: number; to: number } | null>(null);
  /** The end of a book: retell the whole story (may be skipped), then Shyraq's questions. */
  const [finishStep, setFinishStep] = useState<"retell" | "questions" | null>(null);
  /** The last graded retelling of this book, kept in the session for the parent's report. */
  const lastRetell = useRef<{ score: number; missed: string[] } | null>(null);
  /** Результат вопросов — влияет на бонус и показывается в итоге. */
  const [quizResult, setQuizResult] = useState<QuizScore | null>(null);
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
  const [saying, setSaying] = useState<{ phrases: { text: string; language: Language }[]; key: number } | null>(null);
  /** A burst of coins at the wallet (page) or on the finish sheet (book); the number restarts it. */
  const [coinBurst, setCoinBurst] = useState(0);
  const [sceneOpen, setSceneOpen] = useState(false);
  const [shyraqOpen, setShyraqOpen] = useState(false);
  /** The hands-free talk with Shyraq; the microphone is created inside the tap that opens it. */
  const [talk, setTalk] = useState<{ capture: VoiceCapture | null } | null>(null);
  const guide = useGuidePreferences();
  const guideRef = useRef(guide);
  guideRef.current = guide;
  // A different-language book changes the text and speech model, never the child's settings.
  const guideLanguage = guide.language;
  const ui = READER_COPY[guideLanguage];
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
  const levelRewardedThrough = useRef<number | undefined>(undefined);

  /* ── Session bookkeeping (base + delta model) ──
   * base*Ref   — totals carried over from PREVIOUS visits (restored session)
   * saved*Ref  — totals already written to Firestore (session doc + aggregates)
   * The hook's wordsRead / elapsedMs accumulate across pages within THIS visit,
   * so totals are always: base + hookValue.                                    */
  const baseOral = useRef({ confirmed: 0, total: 0 });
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
    struggledWords: [], skippedWords: 0, oralConfirmed: 0, oralTotal: 0,
  });
  const profileBeforeRef = useRef<ChildProfile | null>(null);
  const retellMarksRef = useRef<Set<number>>(new Set());
  const lastRetellPageRef = useRef(0);
  const restoreRef = useRef<{ wordIndex: number } | null>(null);

  // ── Load book, profile, and any open session ──
  useEffect(() => {
    if (!user) return;
    if (!bookId || !profileId) { setLoadError("link"); return; }
    readyToSave.current = false;
    setLoadError("");
    let cancelled = false;
    void (async () => {
      const [b, p] = await Promise.all([
        getBook(bookId),
        getProfile(user.uid, profileId),
      ]);
      if (cancelled) return;
      if (!b || !p) { setLoadError("missing"); return; }
      const open = await openReadingSession(user.uid,profileId,b);
      if (cancelled) return;
      setChapters([]);
      setPractice(false);
      setBook(b);
      setProfile(p);
      if (p) { baseCoinsRef.current = p.coins ?? 0; coinsRef.current = p.coins ?? 0; setCoins(p.coins ?? 0); }
      if (b) retellMarksRef.current = retellCheckpoints(b.pages.length);
      profileBeforeRef.current = p;
      levelRewardedThrough.current = p.levelRewardedThrough;
      {
        setSessionId(open.id);
        confirmedPages.current = open.verifiedPages || {};
        savedWordsRef.current = open.wordsRead;
        savedMsRef.current = open.durationMs;
        baseWordsRef.current = open.wordsRead || 0;
        baseMsRef.current = open.durationMs || 0;
        baseOral.current = { confirmed: open.oralConfirmed ?? 0, total: open.oralTotal ?? 0 };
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
    })().catch(() => { if (!cancelled) setLoadError("network"); });
    return () => {
      cancelled = true;
      readyToSave.current = false;
      profileBeforeRef.current = null;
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
  const { gloss, glossKeys, openGloss, closeGloss } = useWordMeaning(book, pageIndex, words);

  // ── Persistence: throttled autosave + incremental aggregates ──
  const pageIndexRef = useRef(pageIndex);
  pageIndexRef.current = pageIndex;

  const persist = useCallback(
    async (s: ProgressSnapshot, force = false, background = false): Promise<boolean> => {
      if (!readyToSave.current || !user || !sessionId || !book) return true;
      const now = Date.now();
      if (!force && now - lastAutosaveRef.current < AUTOSAVE_MS) return true;
      lastAutosaveRef.current = now;
      const wordsRead = baseWordsRef.current + s.wordsRead;
      const durationMs = baseMsRef.current + s.elapsedMs;
      try {
        const bonus = await saveSessionProgress(user.uid, profileId, sessionId, {
          currentPage: pageIndexRef.current, currentWordIndex: s.currentIndex,
          wordsRead, durationMs, wpm: durationMs > 3000 ? Math.round(wordsRead * 60000 / durationMs) : 0,
          oralConfirmed: baseOral.current.confirmed + s.oralConfirmed, oralTotal: baseOral.current.total + s.oralTotal,
          skippedWords: priorSkipped.current + s.skippedWords,
          verifiedPages: confirmedPages.current,
          ...(book.readingRevision ? { readingRevision: book.readingRevision } : {}),
          nextWord: (book.pages[pageIndexRef.current]?.trim().split(/\s+/u)[s.currentIndex] || "").slice(0,80),
          struggledWords: [...new Set([...priorStruggles.current, ...s.struggledWords])].slice(-30),
          positionPct: positionPercent(pageOffsets, pageIndexRef.current, s.currentIndex), pageCount: book.pages.length,
        }, now, { before: profileBeforeRef.current?.totalWords ?? 0, added: s.wordsRead, paid: levelRewardedThrough.current, background });
        if (bonus && profileBeforeRef.current?.id === profileId) {
          levelRewardedThrough.current = Math.max(levelRewardedThrough.current ?? 0, bonus.level);
          coinsRef.current += bonus.coins;
          setCoins(total => total + bonus.coins);
          setProfile(p => p && p.id === profileId ? { ...p, totalWords: Math.max(p.totalWords ?? 0, bonus.totalWords),
            levelRewardedThrough: Math.max(p.levelRewardedThrough ?? 0, bonus.level), coins: (p.coins ?? 0) + bonus.coins } : p);
          const lang = guideRef.current.language;
          toast({ icon: "coins", ...levelNotice[lang](bonus.level, bonus.coins) });
        }
        savedWordsRef.current = Math.max(savedWordsRef.current, wordsRead);
        savedMsRef.current = Math.max(savedMsRef.current, durationMs);
        return true;
      } catch {
        lastAutosaveRef.current = 0;
        return false;
      }
    }, [user, sessionId, profileId, book, pageOffsets, toast],
  );

  const handleProgress = useCallback(
    (s: ProgressSnapshot) => {
      latestSnapRef.current = s;
      // Счётчик монет НЕ увеличиваем здесь. Раньше он рос на монету за слово,
      // хотя награда давно начисляется постранично, — ребёнок видел одно
      // число, а получал другое. Теперь счётчик двигают только реальные
      // начисления за страницу, уровень и завершение книги.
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
  const finalizeBook = useCallback((quizScore?: QuizScore) => {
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
      if (award.quiet) {
        readyToSave.current = false;
        navigate("/library?profile=" + encodeURIComponent(profileId));
        return;
      }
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
        wordsThisSession: Math.max(0, savedWordsRef.current - baseWordsRef.current),
        msThisSession: Math.max(0, savedMsRef.current - baseMsRef.current),
        booksJustCompleted: 1,
      });
      fresh.forEach((b, i) =>
        setTimeout(
          () => toast({ icon: b.icon, title: BADGE_COPY[b.id]?.[guideRef.current.language].title ?? b.title,
            description: BADGE_COPY[b.id]?.[guideRef.current.language].goal ?? b.description }),
          800 + i * 1200,
        ),
      );
    })().catch(() => toast({ title: READER_COPY[guideRef.current.language].extrasError }));
  }, [user, sessionId, book, profile, profileId, persist, toast, navigate]);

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

  const previousLanguage = useRef(guideLanguage);
  useEffect(() => {
    if (previousLanguage.current !== guideLanguage) {
      previousLanguage.current = guideLanguage;
      // A queued hint must not play in the previous language after the settings sheet closes.
      if (voiceInUse.current) stopGuide();
    }
  }, [guideLanguage, stopGuide]);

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
    const phrases: { text: string; language: Language }[] = [];
    let offset = 0;
    const spoken = parts.map(part => {
      if ("effect" in part) return part;
      const text = "text" in part ? part.text : guideLines[part.language][part.line];
      const first = offset;
      offset += text.split(/\s+/).filter(Boolean).length;
      phrases.push({ text, language: part.language });
      const inner = part.follow;
      return { ...part, follow: (word: number) => { inner?.(word); showSaid(first + word); } };
    });
    let id = 0;
    const begin = () => {
      id = ++guideRun.current;
      voiceInUse.current = true;
      clearTimeout(releaseInput.current);
      readerRef.current.pauseForGuide(true);
      if (phrases.length) setSaying({ phrases, key: id });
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
    const saved = positions.current.get(next) ?? 0;
    // Going back to a finished page must not immediately auto-turn it again.
    const length = book?.pages[next]?.match(/\S+/gu)?.length ?? 0;
    restoreRef.current = { wordIndex: saved < length ? saved : 0 };
    setPageDone(false);
    setPageAward(null);
    setGuideMessage(null);
    setStars(null);
    pageMisses.current = 0;
    setGuideError(false);
    if (guide.effects) { activateGuide(); void playGuide([{ effect: "page" }]); }
    setPageIndex(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [activateGuide, guide.effects, playGuide, stopGuide, book]);

  const nextPage = useCallback(() => {
    const current = pageIndexRef.current;
    if (current + 1 >= pagesLenRef.current) { stopGuide(); finishBookRef.current(); return; }
    const finishedSavedPage = baseWordsRef.current > 0 && (positions.current.get(current) ?? -1) >= wordsLenRef.current;
    if (retellMarksRef.current.has(current) && current >= lastRetellPageRef.current &&
        (confirmedPages.current[current]?.length || finishedSavedPage)) {
      stopGuide();
      readerRef.current.pause();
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
      // A server reply can confirm a whole phrase at once. Let the reading
      // marker reveal the trail in order, without flashing a row of rings or
      // forcing a layout for each word. Keep the reward for individual practice.
      if (indices.length === 1 && !readerRef.current?.isListening &&
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const el = document.querySelector<HTMLElement>('[data-word-index="' + indices[0] + '"]');
        if (el) {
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
          const { language, spoken } = guideRef.current;
          if (spoken && guideRun.current === guideBeforeSave) void playGuide([coachLine(language, WALLET[language].line, "reward")], { automatic: true }).finally(settle);
          else settle();
        }, earned ? 650 : 0);
        else settle();
        return;
      }
      if (!completed || !guide.spoken) { settle(); return; }
      // The coin sound has played at the moment the coins landed; the praise follows it.
      window.setTimeout(() => {
        const { language, spoken } = guideRef.current;
        if (spoken && pageIndexRef.current === page && guideRun.current === guideBeforeSave) void playGuide([{ language, line: "praise" }], { automatic: true }).finally(settle);
        else settle();
      }, earned ? 650 : 0);
    }).catch(() => { settle(); toast({ title: READER_COPY[guideRef.current.language].rewardSaveError }); });
    if (manually) nextPage();
  }, [spokenCount, user, profileId, bookId, sessionId, persist, guide.spoken, guide.effects, nextPage, playGuide, toast]);

  const speechServiceEnabled = SPEECH_SERVICE_ENABLED && !!user && !!profile;
  const canRecordClips = speechServiceEnabled && phraseRecordingAvailable();
  const [practiceIndex, setPracticeIndex] = useState<number | null>(null);

  const reader = useSpeechReader({
    words,
    markPage: JSON.stringify([profileId, bookId, pageIndex]),
    lang: SPEECH_LANG_TAGS[book?.language ?? "ru"],
    serverEnabled: speechServiceEnabled,
    fastHighlight: guide.fastHighlight,
    onPageComplete: handlePageComplete,
    onWordsVerified,
    onProgress: handleProgress,
  });

  // Поделиться результатом: Web Share API на телефоне, иначе копирование.
  const shareResult = useCallback(async () => {
    const wpm = reader.wpm || latestSnapRef.current.wpm || 0;
    const text = ui.shareText(profile?.name ?? ui.someone, book?.title ?? "", wpm) + " 📚";
    try {
      if (navigator.share) {
        await navigator.share({ title: "Bookser", text });
      } else {
        await navigator.clipboard.writeText(text);
        toast({ icon: "📋", title: ui.copied, description: ui.copiedHint });
      }
    } catch {
      /* пользователь отменил — это не ошибка */
    }
  }, [reader, profile, book, toast, ui]);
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
    if (!pageDone || finished || practice || retellFor || finishStep || sceneOpen || shyraqOpen || talk || tricky || wallet || heroShop || gloss || guidePlaying) return;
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
  }, [pageDone, finished, practice, retellFor, finishStep, sceneOpen, shyraqOpen, talk, tricky, wallet, heroShop, guidePlaying, gloss]);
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
    closeGloss();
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
    const spoken = tappedPronunciation(text, book.language, narrationStress);
    const playback = playGuide([{ language: book.language, text: spoken, slow: true }]);
    const run = guideRun.current;
    const status = await playback;
    if (guideRun.current !== run) return;
    setSpokenWord(null);
    if (status === "unavailable") setGuideError(true);
  }, [activateGuide, book, playGuide, speechServiceEnabled, words, narrationStress]);

  const explainWord = useCallback((index: number, element: HTMLElement) => {
    // A lookup is not reading practice. Stop listening before the spoken
    // word starts, without seeking or awarding anything for the tap.
    const live = readerRef.current;
    if (live.isListening || live.isStarting) live.pause();
    openGloss(index, element);
  }, [openGloss]);

  const hoverWord = useCallback((index: number) => {
    // The pointer can stay over a word while the microphone opens or the text
    // scrolls. Recheck when the hover timer fires, even if it was queued earlier.
    const { isListening, isStarting } = readerRef.current;
    if (!isListening && !isStarting && !voiceInUse.current && audioReady()) void pronounceWord(index);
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
    if (!discovery || guide.spoken) audio.push(discovery ? coachLine(language, text, "reward") : { language, text });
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
    const capture = VoiceCapture.begin();
    reader.pause();
    stopGuide();
    activateGuide();
    setTalk({ capture });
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
    if (el) revealWord(el, true);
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
      readerRef.current.seek(0, confirmedPages.current[pageIndexRef.current]);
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
    // Browsing untouched pages should not create missed words or move a saved cursor.
    if (reader.getCursor() === 0 && !reader.isListening && !reader.isStarting) {
      if (pageIndex + 1 < pagesLenRef.current) movePage(pageIndex + 1);
      else { stopGuide(); finishBook(); }
      return;
    }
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
    // The displayed cursor can be waiting on a slow decoder while the
    // child is still speaking. Do not let a hint discard that utterance.
    let timer: number;
    const prompt = () => {
      if (readerRef.current.getCursor() !== index || document.hidden) return;
      if (!readerRef.current.mayPlayHint()) {
        timer = window.setTimeout(prompt, 500);
        return;
      }
      autoHints.current.add(key);
      if (!repeat) setGuideMessage("idle");
      const parts: GuideAudio[] = repeat
        ? [repeat.attempts >= 3
          ? coachLine(guideLanguage, stuckLine(guideLanguage, repeat.attempts, repeat.index), "retry")
          : { language: guideLanguage, line: "retry" }]
        : [{ language: guideLanguage, line: "idle" }];
      if (repeat && book) parts.push({ language: book.language, text: wordPronunciation(repeat.word), slow: true });
      void playGuide(parts, { automatic: true });
      // Wait until the child has stopped trying: each new attempt restarts this timer, so Shyraq
      // never talks (and closes the microphone) while the child is still reading the word.
    };
    timer = window.setTimeout(prompt, repeat ? 2800 : 9200);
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
    readerRef.current.seek(index, confirmedPages.current[page]);
    // The microphone is still off on resume. Bring the bookmark into this
    // page's scrollport once the resume dialog has released its focus.
    if (shyrakShell && index > 0 && index < wordsLenRef.current) {
      requestAnimationFrame(() => {
        if (page !== pageIndexRef.current) return;
        const word = document.querySelector<HTMLElement>(`.sh-reader-text [data-word-index="${index}"].word-current`);
        if (word) revealWord(word);
      });
    }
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
    let active = true;
    const suspend = () => {
      readerRef.current.pause();
      stopGuide();
      if (readyToSave.current) void persist(latestSnapRef.current, true, true);
    };
    const hide = () => {
      if (document.hidden) { suspend(); return; }
      if (!user || !readyToSave.current) return;
      const wallet = coinsRef.current;
      void getProfile(user.uid, profileId).then(p => {
        if (!active || !p || coinsRef.current !== wallet || document.hidden) return;
        levelRewardedThrough.current = p.levelRewardedThrough;
        coinsRef.current = p.coins ?? 0;
        setCoins(coinsRef.current);
        setProfile(p);
      }).catch(() => { /* A later checkpoint retries any outstanding bonus. */ });
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", suspend);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", suspend);
    };
  }, [persist, stopGuide, user, profileId]);

  if (loadError) return <main className="world-shell max-w-xl py-10 space-y-4">
    <h1 className="text-2xl font-bold">{LOAD_COPY[guideLanguage].title}</h1><p role="alert">{LOAD_COPY[guideLanguage][loadError]}</p>
    <button className="world-primary" onClick={() => setRetry(n => n + 1)}>{LOAD_COPY[guideLanguage].retry}</button>
    <a className="world-secondary" href="/profiles">{LOAD_COPY[guideLanguage].readers}</a>
    <a className="bar-link underline" href={transferLink(location.pathname + location.search)}>{LOAD_COPY[guideLanguage].transfer}</a>
  </main>;
  if (!book || !profile || !sessionId) {
    return (
      <div className="min-h-dvh flex items-center justify-center text-slate-400" role="status">
        {LOAD_COPY[guideLanguage].loading}
      </div>
    );
  }

  const oralTotal = baseOral.current.total + latestSnapRef.current.oralTotal;
  const glow = readingLight((profileBeforeRef.current?.totalWords ?? profile.totalWords) + latestSnapRef.current.oralConfirmed);
  const oralCorrect = baseOral.current.confirmed + latestSnapRef.current.oralConfirmed;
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
      readerRef.current.seek(0, confirmedPages.current[0]);
    }
    setResumePrompt(null);
  };

  const stopAndExit = async (to?: unknown) => {
    if (savingExit) return;
    setSavingExit(true);
    readerRef.current.pause();
    stopGuide();
    if (!await persist(latestSnapRef.current, true)) {
      setSavingExit(false); toast({ title: ui.bookmarkError(ui.stop) }); return;
    }
    navigate(to === "market" ? `/home?profile=${profileId}&market=1` : `/library?profile=${profileId}`);
  };


  // The reader's pieces, shared by both layouts (classic and the campfire scene). Same elements, props and handlers.
  const headerEl = <ReaderHeader book={book} language={guideLanguage} page={pageIndex + 1} progress={progressPct} coins={coins}
        elapsed={fmtClock(baseMsRef.current + reader.elapsedMs)} wpm={reader.wpm}
        fontSize={fontSizePx} adjustType={adjustType} back={stopAndExit}
        turns={{ prev: () => movePage(pageIndex - 1), next: forward, ready: pageDone }}
        showSource={source ? () => setShowSource(true) : undefined} />;
  const missionEl = !finished && (missionActive(firstRun) || missionDone?.page === pageIndex) && <p className="mission-chip" role="status"
          lang={guideLanguage} data-done={missionDone?.page === pageIndex ? "true" : undefined}>
          <Flag size={18} strokeWidth={2.6} aria-hidden="true" />
          <span>{missionDone?.page === pageIndex ? MISSION[guideLanguage].done(missionDone.coins)
            : MISSION[guideLanguage].chip(missionReward(spokenCount, earnedToday(profile, localDay()), readerWordValue(profile.age)))}</span>
        </p>;
  const surfaceEl = <ReadingSurface key={`text-${pageIndex}`} language={book.language} guideLanguage={guideLanguage} words={words} paragraphSizes={paragraphSizes}
          registerWordEl={reader.registerWordEl} fontSizePx={shownFontPx} spokenIndex={spokenWord?.index ?? null}
          onWord={speechServiceEnabled && !finished ? pronounceWord : undefined}
          glossary={glossKeys} onGloss={explainWord} band={band}
          onHoverWord={speechServiceEnabled && !gloss && !reader.isListening && !reader.isStarting && !finished && !sceneOpen && !shyraqOpen && !talk && !retellFor && !finishStep && !resumePrompt && practiceIndex === null ? hoverWord : undefined} />;
  const glossEl = gloss && <GlossaryBubble target={gloss} language={book.language} playing={guidePlaying} close={closeGloss}
          retry={() => openGloss(gloss.index, gloss.anchor)}
          listen={speechServiceEnabled ? entry => { reader.pause(); void playShyraq([{ language: book.language, text: narrationText(glossarySpeech(gloss.word, entry, book.language), book.language, narrationStress) }]); } : undefined} />;
  const sceneEl = illustrations[pageIndex] && <StoryScene key={`art-${pageIndex}`} picture={illustrations[pageIndex]} guideLanguage={guideLanguage}
          onExplore={changeScene} playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel}
          narrate={speechServiceEnabled ? narrateScene : undefined} stop={stopGuide} />;
  const guideEl = <ReadingGuide language={guideLanguage} bookLanguage={book.language} listening={reader.isListening} playing={guidePlaying}
          issue={reader.issue} hint={engineText(guideLanguage, reader.listeningHint)} message={guideMessage} cheer={cheer} combo={combo}
          spokenWord={spokenWord} saying={saying} subscribeVoiceLevel={subscribeVoiceLevel}
          retryWord={reader.isListening && reader.issue ? reader.retryWord : undefined}
          listenWord={speechServiceEnabled && issueIndex !== undefined ? () => void pronounceWord(issueIndex) : undefined}
          chat={speechServiceEnabled ? { label: canRecordClips ? talkLines[guideLanguage].title : shyraqCopy[guideLanguage].open, open: openShyraq } : undefined}
          stop={stopGuide} />;
  const rewardsEl = <PageRewards language={guideLanguage} subscribe={reader.subscribeCursor} getVerified={getVerifiedOnPage}
          wordCount={spokenCount} done={pageDone} earned={pageAward?.page === pageIndex ? pageAward.coins : 0}
          saving={pendingRewardPage === pageIndex} combo={combo}
          stars={stars?.page === pageIndex ? stars.count : null} />;
  const pageNavEl = <nav className="reader-page-nav" aria-label={ui.pages}>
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
        </nav>;
  const pauseEl = <button className="reader-pause" aria-label={ui.pause} title={ui.pause} onClick={reader.pause}>
    <Pause size={18} strokeWidth={2.3} aria-hidden="true" /><span>{ui.pause}</span>
  </button>;
  const statusEl = <>
        {guideError && <p role="status" className="reader-compatibility">{ui.voiceDown}</p>}
        <div className={reader.isListening ? "reader-live" : "reader-paused"}>
          {reader.isListening && (
            <div className="reader-live-row">
              <div className="reader-live-prompt">
                <span className="reader-live-dot" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="eyebrow" role="status">{reader.engine === "device" ? ui.listeningDevice : ui.listening}
                    <span className="reader-mic-level" aria-hidden="true"><i /><i /><i /><i /><i /></span></p>
                  <CurrentWord language={book.language} words={words} subscribeFocus={reader.subscribeFocus} />
                </div>
              </div>
              <div className="reader-live-actions">
                <button className="btn-ghost reader-skip" onClick={reader.skipWord}>
                  {ui.skip} <SkipForward size={16} strokeWidth={2.2} aria-hidden="true" />
                </button>
                {!shyrakShell && pauseEl}
              </div>
            </div>
          )}

          {reader.isListening && reader.useDevice && <button className="reader-bookmark" onClick={reader.useDevice}>{ui.deviceSwitch}</button>}
          {reader.deviceStage === "model" && <p className="reader-compatibility" role="status">
            {ui.deviceDownload(reader.deviceDownloadMB)}
          </p>}
          {reader.isListening && !reader.issue && reader.listeningHint && <p className="reader-live-hint" role="status">{engineText(guideLanguage, reader.listeningHint)}</p>}
          {reader.speechError && <p role="alert" className="reader-compatibility">{engineText(guideLanguage, reader.speechError)}</p>}
          {!reader.isSupported && (
            <p className="reader-compatibility">{ui.unsupported}</p>
          )}
          {(!reader.isSupported || reader.speechError) && !reader.isStarting && !reader.isListening && (
            <button className="reader-manual-step" onClick={reader.skipWord}>{ui.manualStep}</button>
          )}
        </div>
  </>;
  const goEl = <FloatingGo key={pageIndex} ui={ui} cancel={reader.isStarting ? reader.pause : undefined}>
          {pageDone ? (
            <button type="button" className="btn-primary reader-go" onClick={forward}>
              {ui.go}<ChevronRight size={24} strokeWidth={2.6} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" className="btn-primary reader-go" onClick={startReading}
              disabled={!reader.isSupported || reader.isStarting || guidePlaying}>
              <Mic size={24} strokeWidth={2.4} aria-hidden="true" />{startLabel}
            </button>
          )}
        </FloatingGo>;
  const toolsEl = !reader.isStarting && <div className="reader-paused-actions" id="reader-tools" role="group" aria-label={ui.controls} tabIndex={-1}>
          {trickyWords.length >= 2 && !pageDone && <button type="button" className="reader-bookmark reader-tile" data-tone="warmup"
            aria-label={ui.warmup + " · " + ui.warmupWords(Math.min(3, trickyWords.length))} onClick={() => openTricky("warmup")}>
            <Flame size={24} aria-hidden="true" /><span>{ui.warmup}</span>
          </button>}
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
          <GuideSettingsButton inMenu={shyrakShell}
            practice={profile.id === profileId && canUseGradeFour(profile.age) ? {
              label: skillsCopy[guideLanguage].practice + " · " + skillsCopy[guideLanguage].duration,
              open: () => { reader.pause(); stopGuide(); setPractice(true); },
            } : undefined}
            allowFast={reader.engine === "server" && (book.language === "ru" || book.language === "en")} />
        </div>;
  const shyrakProps: ShyrakReaderProps = {
    readingLight: glow,
    els: { pause: pauseEl, mission: missionEl, surface: surfaceEl, gloss: glossEl, scene: sceneEl, guide: guideEl, rewards: rewardsEl,
      pageNav: pageNavEl, status: statusEl, go: goEl, tools: toolsEl },
    book, profile, page: pageIndex, coins, percent: progressPct, finished, listening: reader.isListening, starting: reader.isStarting,
    ui, guideLanguage, fontSize: fontSizePx, adjustType, back: () => void stopAndExit(), toMarket: () => void stopAndExit("market"),
    talk: speechServiceEnabled ? openShyraq : undefined, prev: () => movePage(pageIndex - 1), next: forward, pageReady: pageDone,
    showSource: source ? () => setShowSource(true) : undefined,
  };
  const classicLayout = <>
      {headerEl}

      <div className="reader-body">
      <main className="reader-page flex-1" id="reader-passage" tabIndex={-1}>
        {missionEl}
        {surfaceEl}
        {glossEl}
        {sceneEl}
      </main>

      {/* Controls */}
      {!finished && <div className="reader-dock">
      <footer className="reader-controls z-20" aria-label={ui.controls}
        data-stay-visible={reader.isListening}>
        {guideEl}
        {rewardsEl}
        {pageNavEl}
        {statusEl}
      </footer>
      {!reader.isListening && <div className="reader-command-group">
        {goEl}
        {toolsEl}
      </div>}
      </div>}
      </div>
  </>;
  return (
    <IllustrationAgeProvider value={readerIllustrationBand(profile.age)}>
    {/* Stage the focus: while the child reads (or Shyraq speaks) the surroundings step back a little.
        Both flags change on start/stop only, never per speech event. */}
    <div className={"reader-shell min-h-dvh flex flex-col" + (shyrakShell ? " sh-reader-shell" : "")} lang={guideLanguage} onPointerDownCapture={speechServiceEnabled ? activateGuide : undefined}
      data-focus={reader.isListening ? "reading" : guidePlaying ? "guide" : undefined}>
      {shyrakShell ? <ShyrakReaderLayout {...shyrakProps} /> : classicLayout}

      {practice && user && profile.id === profileId && canUseGradeFour(profile.age) &&
        <Suspense fallback={<span role="status">{skillsCopy[guideLanguage].practice}…</span>}>
          <ModoPractice key={user.uid + "/" + profile.id} uid={user.uid} profileId={profile.id} language={guideLanguage} close={() => setPractice(false)} />
        </Suspense>}
      {tricky && book && !resumePrompt && <TrickyWordsSheet language={book.language} guideLanguage={guideLanguage} bookStress={narrationStress}
        words={tricky === "warmup" ? trickyWords.slice(0, 3) : trickyWords} glossary={tricky === "glossary"} autoSpeak={guide.spoken}
        canRecord={canRecordClips} profileId={profileId} playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel}
        play={(parts, options) => { activateGuide(); return playGuide(parts, options); }} close={() => { stopGuide(); setTricky(null); }} />}

      {talk && <ShyraqTalk language={guideLanguage} bookLanguage={book.language} readingLight={glow} bookStress={narrationStress} capture={talk.capture} profileId={profileId}
        voice={{ activate: activateGuide, speak: speakGuide, prepare: prepareGuide, stop: stopGuideAudio, subscribeVoiceLevel }}
        context={{ title: book.title, page: pageContent, word: wordPronunciation(words[reader.getCursor()]), words: trickyWords.map(w => w.word),
          scene: illustrations[pageIndex]?.art?.kind !== "initial" && illustrations[pageIndex]?.art?.language === book.language
            ? illustrations[pageIndex].art.alt : undefined }}
        readPage={() => { closeTalk(); void listenToPage(); }} close={closeTalk} />}

      {shyraqOpen && <ShyraqDialog readingLight={glow} language={guideLanguage} bookLanguage={book.language} profileId={canRecordClips ? profileId : ""}
        title={book.title} page={pageContent}
        word={wordPronunciation(words[reader.getCursor()])}
        scene={illustrations[pageIndex]?.art?.kind !== "initial" && illustrations[pageIndex]?.art?.language === book.language
          ? illustrations[pageIndex].art.alt : undefined}
        playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel} play={playShyraq}
        readPage={() => { showShyraq(false); void listenToPage(); }} close={() => showShyraq(false)} />}

      {canRecordClips && user && practiceIndex !== null && words[practiceIndex] && (
        <PronunciationSheet key={[profileId,bookId,pageIndex,practiceIndex].join("/")} word={words[practiceIndex]} language={book.language} guideLanguage={guideLanguage}
          uid={user.uid} profileId={profileId} sessionId={sessionId}
          onClose={() => setPracticeIndex(null)} onMatch={ms => {
            if (reader.getCursor() === practiceIndex) reader.acceptPractice(ms);
            setPracticeIndex(null);
          }} />
      )}
      {/* READ-09: resume dialog */}
      {resumePrompt && (
        <RoomSheet title={ui.resumeTitle} onClose={stopAndExit} className="small-sheet text-center space-y-4">
            <div className="resume-cover"><BookJacket book={book} sizes="224px" /></div>
            <h2 className="font-display font-extrabold text-2xl text-ink dark:text-white" lang={book.language}>{book.title}</h2>
            <p className="text-sm text-ink-soft dark:text-ink-faint">
              {ui.resumeBefore}{" "}
              <span className="text-brand-500 font-extrabold">
                {positionPercent(pageOffsets, resumePrompt.page, resumePrompt.wordIndex)}%
              </span>{" "}
              {ui.resumeAfter}
            </p>
            <div className="rounded-2xl bg-black/[0.03] dark:bg-white/5 p-4 grid grid-cols-2 gap-2">
              <div>
                <p className="font-display font-extrabold text-2xl text-ink dark:text-white">{resumePrompt.wordsRead}</p>
                <p className="text-xs text-ink-faint">{ui.resumeWords}</p>
              </div>
              <div>
                <p className="font-display font-extrabold text-2xl text-ink dark:text-white">{fmtClock(resumePrompt.durationMs)}</p>
                <p className="text-xs text-ink-faint">{ui.resumeTime}</p>
              </div>
            </div>
            <button className="btn-primary w-full" onClick={() => resume(true)}>{ui.resumeContinue}</button>
            <button className="btn-ghost w-full" onClick={() => resume(false)}><RotateCcw className="w-4 h-4 inline -mt-0.5 mr-1.5" strokeWidth={2.4} />{ui.restart}</button>
        </RoomSheet>
      )}

      {/* The opening and cause questions belong to the pages just read. */}
      {retellFor && book && (
        <ShyraqQuestions key={retellFor.to} book={book} illustrations={illustrations}
          language={book.language} guideLanguage={guideLanguage} title={book.title} age={profile.age ?? 7}
          text={book.pages.slice(retellFor.from, retellFor.to + 1).join("\n\n")}
          device={reader.device} engine={reader.engine} voiceProfile={canRecordClips ? profileId : undefined}
          speak={speechServiceEnabled} playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel} play={playShyraq} stopAudio={stopGuide}
          chapter={{ first: retellFor.from === 0, complete(entry) {
            setChapters(list => [...list.filter(r => r.question.task !== entry.question.task), entry]);
            setRetellFor(null);
            movePage(retellFor.to + 1);
          } }}
          onFinished={() => { setRetellFor(null); movePage(retellFor.to + 1); }}
        />
      )}

      {/* The end of the book: retell the whole story, then Shyraq's questions (who? what? how?) */}
      {finishStep === "retell" && book && (
        <RetellDialog
          open mode="book"
          device={reader.device}
          engine={reader.engine}
          chunkText={book.pages.join("\n\n")}
          language={book.language} guideLanguage={guideLanguage}
          playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel} play={playShyraq} stopAudio={stopGuide}
          voiceProfile={canRecordClips ? profileId : undefined}
          speak={speechServiceEnabled} title={book.title} age={profile?.age ?? 7} onGraded={keepRetell}
          onContinue={() => setFinishStep("questions")}
        />
      )}
      {finishStep === "questions" && book && (
        <ShyraqQuestions book={book} illustrations={illustrations}
          language={book.language} guideLanguage={guideLanguage} title={book.title} age={profile?.age ?? 7} text={book.pages.join("\n\n")}
          device={reader.device} engine={reader.engine} voiceProfile={canRecordClips ? profileId : undefined}
          speak={speechServiceEnabled} playing={guidePlaying} subscribeVoiceLevel={subscribeVoiceLevel} play={playShyraq} stopAudio={stopGuide}
          previous={chapters} onFinished={finalizeBook}
        />
      )}

      {showSource && source && <RoomSheet title={ui.source} onClose={() => setShowSource(false)} className="small-sheet space-y-3 source-sheet">
        <h2 className="font-display font-extrabold text-xl text-ink dark:text-white" lang={book.language}>{book.title}</h2>
        <p>{source.attribution}</p>
        <p className="text-sm text-ink-faint">{ui.license}: {(ui.licenseNames as Record<string, string>)[source.license] ?? LICENSE_NAME[source.license] ?? source.license}{source.licenseUrl ? ` (${source.licenseUrl})` : ""}</p>
        {source.url && <p className="text-sm text-ink-faint">{ui.sourceUrl}: <span translate="no">{source.url}</span></p>}
        <p className="text-sm text-ink-faint">{ui.allSources}</p>
        <button type="button" className="btn-primary w-full" onClick={() => setShowSource(false)}>{ui.ok}</button>
      </RoomSheet>}
      {completionSave !== "idle" && <RoomSheet title={ui.result} className="small-sheet space-y-4">
        {completionSave === "saving" ? <p role="status">{ui.saving}</p> : <>
          <p role="alert">{ui.saveError}</p>
          <button className="world-primary" onClick={() => finalizeBook(quizResult ?? undefined)}>{ui.retrySave}</button>
        </>}
      </RoomSheet>}

      {wallet && !finished && <aside className="wallet-bubble" aria-label={WALLET[guideLanguage].line} lang={guideLanguage}>
        <span className="wallet-bubble-art" aria-hidden="true">
          <ShyraqAvatar readingLight={glow} subscribeVoiceLevel={subscribeVoiceLevel} playing={guidePlaying} mood="celebrate" />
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
      {pageAward?.page === pageIndex && <PageCoins origins={pageAward.origins} event={pageAward.event} spread={shyrakShell ? 300 : 720} />}
      {!finished && <CoinBurst event={coinBurst} />}

      <CardReveal
        card={wonCard}
        language={guideLanguage}
        onClose={() => setWonCard(null)}
      />

      {finished && !wonCard && (
        <>
          <Fireworks />
          <RoomSheet title={`${ui.wellDone}, ${profile.name}!`} className="small-sheet finish-sheet">
            {/* Shyraq says it himself, in his bubble; the coins are the big number; one button to go on. */}
            <section className="shyraq-says finish-says" aria-label={ui.result}>
              <span className="shyraq-says-art" aria-hidden="true">
                <ShyraqAvatar readingLight={glow} subscribeVoiceLevel={subscribeVoiceLevel} playing={guidePlaying} mood="celebrate" />
              </span>
              <div className="shyraq-says-bubble">
                <h2 lang={guideLanguage}>{ui.wellDone}, {profile.name}!</h2>
                <p lang={guideLanguage}>{ui.finishLine(book.title, savedWordsRef.current)}</p>
              </div>
            </section>

            <div className="finish-coins" role="status">
              <CoinBurst event={coinBurst} inline />
              <BookserIcon value="coins" size={44} />
              <strong>+{awardInfo?.coins ?? 0}</strong>
              <span>{ui.coins(awardInfo?.coins ?? 0)}</span>
            </div>

            <ul className="finish-chips" aria-label={ui.review}>
              <li><Star size={18} aria-hidden="true" /><b>{[...bookStars.current.values()].reduce((a, b) => a + b, 0)}</b> / {book.pages.length * 3} {ui.stars}</li>
              <li><BookserIcon value="pace" size={20} /><b>{reader.wpm || latestSnapRef.current.wpm || "—"}</b> {ui.pace}</li>
              {streakInfo && streakInfo.grew && streakInfo.streak > 1 &&
                <li data-tone="flame"><BookserIcon value="🔥" size={20} /><b>{streakInfo.streak}</b> {ui.streak(streakInfo.streak)}</li>}
              {missionDone && <li data-tone="flame" className="finish-mission" lang={guideLanguage}><Flag size={18} aria-hidden="true" /><b>{MISSION[guideLanguage].finished}</b></li>}
              {oralTotal > 0 && <li title={skillsCopy[guideLanguage].explanation}>
                {skillsCopy[guideLanguage].accuracy} <b>{Math.round(100 * oralCorrect / oralTotal)}%</b>
              </li>}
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
              <p className="finish-note">{AWARD_EXPLANATION[awardInfo.reason][guideLanguage]}</p>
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
