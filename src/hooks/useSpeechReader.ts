/**
 * useSpeechReader — karaoke reading engine.
 *
 * Responsibilities are split deliberately:
 *   • ReadingAligner (src/lib/alignment.ts) decides WHERE the cursor is.
 *     It is pure and unit-tested (test/alignment.test.mjs).
 *   • This hook owns the microphone, the DOM highlighting and the timers.
 *
 * Performance rules (breaking these reintroduces the reading lag):
 *   1. Never setState per speech event — `onresult` fires 5–15×/sec.
 *   2. Highlighting toggles CSS classes directly on the word <span>s.
 *   3. Progress/WPM sync on a 1-second tick; the reading surface is memoized.
 *
 * Synchronisation rule:
 *   The "read this word" prompt must never lag the highlight. It therefore
 *   does NOT read the throttled React state — it subscribes to cursor changes
 *   and re-renders only itself, immediately.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ReadingAligner, wordsPerMinute } from "@/lib/alignment";

export interface SpeechReaderOptions {
  words: string[];
  lang: string;
  onPageComplete: (matchedOnPage: number) => void;
  onProgress?: (state: ProgressSnapshot) => void;
  /**
   * Платное распознавание казахского как подстраховка. Полностью опционально:
   * без него движок работает ровно как раньше. Передаётся только для книг на
   * казахском и только когда функция включена (флаг + тариф Blaze).
   */
  sttFallback?: {
    profileId: string;
    /** Вызывается движком, когда чтение застряло на казахском тексте. */
    onStall: (recentWords: string[]) => void;
  };
}

export interface ProgressSnapshot {
  currentIndex: number;
  wordsRead: number;
  elapsedMs: number;
  wpm: number;
  /** Words the child needed several attempts on — for the parent report. */
  struggledWords: string[];
  skippedWords: number;
}

export interface SpeechReaderApi {
  currentIndex: number;
  wordsRead: number;
  wpm: number;
  elapsedMs: number;
  isListening: boolean;
  isSupported: boolean;
  isStarting: boolean;
  speechError: string | null;
  acceptPractice: (elapsedMs: number) => void;
  /** Live cursor — subscribe for instant updates, never throttled. */
  subscribeCursor: (fn: (index: number) => void) => () => void;
  getCursor: () => number;
  start: () => void;
  pause: () => void;
  skipWord: () => void;
  seek: (index: number) => void;
  /**
   * Align a standalone recording. Optional duration counts microphone time for manual phrases.
   */
  feedExternal: (text: string, recordedMs?: number) => void;
  registerWordEl: (index: number, el: HTMLElement | null) => void;
}

const CASCADE_MS = 130;
const SYNC_INTERVAL_MS = 1000;
const RESTART_BACKOFF_MS = 250;

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((e: SpeechResultEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
}
interface SpeechResultEventLike {
  results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
  resultIndex: number;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as
    | (new () => SpeechRecognitionLike)
    | null;
}

/**
 * После скольких тактов речи без движения курсора считаем, что чтение
 * застряло, и уведомляем внешнюю политику эскалации. Число намеренно
 * заметное: платный путь — крайняя мера, сначала пусть отработает
 * бесплатное восстановление выравнивателя.
 */
const STALL_NUDGE_AT = 5;

export function useSpeechReader(opts: SpeechReaderOptions): SpeechReaderApi {
  const { words, lang, onPageComplete, onProgress } = opts;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [wordsRead, setWordsRead] = useState(0);
  const [wpm, setWpm] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const isSupported = !!getSpeechRecognitionCtor();

  const alignerRef = useRef<ReadingAligner>(new ReadingAligner());
  const wordsReadRef = useRef(0);
  const skippedRef = useRef(0);
  const matchedOnPage = useRef(0);
  /** Words the child struggled on this session (deduped, capped). */
  const struggledRef = useRef<string[]>([]);
  /** Подряд идущие такты речи без движения курсора — сигнал застревания. */
  const stallCountRef = useRef(0);
  /** Слово, помеченное как ошибочно прочитанное, и таймер снятия метки. */
  const missIndexRef = useRef<number | null>(null);
  const missTimerRef = useRef<number | null>(null);
  const sttFallbackRef = useRef(opts.sttFallback);
  sttFallbackRef.current = opts.sttFallback;
  const startedAtRef = useRef<number | null>(null);
  const accumulatedMsRef = useRef(0);
  const listeningRef = useRef(false);
  const wantListeningRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const wordElsRef = useRef(new Map<number, HTMLElement>());
  const currentElRef = useRef<HTMLElement | null>(null);
  const cascadeTimersRef = useRef<number[]>([]);
  const pageDoneRef = useRef(false);
  const onPageCompleteRef = useRef(onPageComplete);
  const onProgressRef = useRef(onProgress);
  onPageCompleteRef.current = onPageComplete;
  onProgressRef.current = onProgress;

  // ── Instant cursor notification (prompt must not lag the highlight) ──
  const cursorSubsRef = useRef(new Set<(i: number) => void>());
  const notifyCursor = useCallback((i: number) => {
    cursorSubsRef.current.forEach((fn) => fn(i));
  }, []);
  const subscribeCursor = useCallback((fn: (index: number) => void) => {
    cursorSubsRef.current.add(fn);
    fn(alignerRef.current.cursor);
    return () => {
      cursorSubsRef.current.delete(fn);
    };
  }, []);
  const getCursor = useCallback(() => alignerRef.current.cursor, []);

  // ── Page load: the aligner drops speech from the previous page ──
  useEffect(() => {
    alignerRef.current.setPage(words, 0);
    pageDoneRef.current = false;
    matchedOnPage.current = 0;
    cascadeTimersRef.current.forEach(clearTimeout);
    cascadeTimersRef.current = [];
    currentElRef.current = null;
    for (const [index, el] of wordElsRef.current) {
      el.classList.remove("word-read", "word-current", "word-pending", "word-missed");
      el.classList.add(index === 0 ? "word-current" : "word-pending");
      if (index === 0) currentElRef.current = el;
    }
    setCurrentIndex(0);
    notifyCursor(0);
  }, [words, notifyCursor]);

  // ── DOM highlighting, with a strict single-cursor invariant ──
  const paintWord = useCallback((index: number, state: "read" | "current" | "pending") => {
    const el = wordElsRef.current.get(index);
    if (!el) return;
    if (state === "current") {
      if (currentElRef.current === el) return;
      const prev = currentElRef.current;
      if (prev) {
        prev.classList.remove("word-current");
        const pi = Number(prev.dataset.wordIndex ?? -1);
        prev.classList.add(
          pi > -1 && pi < alignerRef.current.cursor ? "word-read" : "word-pending",
        );
      }
      el.classList.remove("word-read", "word-pending");
      el.classList.add("word-current");
      currentElRef.current = el;
      return;
    }
    if (currentElRef.current === el) currentElRef.current = null;
    el.classList.remove("word-read", "word-current", "word-pending");
    el.classList.add(`word-${state}`);
  }, []);

  const registerWordEl = useCallback((index: number, el: HTMLElement | null) => {
    if (el) {
      wordElsRef.current.set(index, el);
      const i = alignerRef.current.cursor;
      el.classList.remove("word-read", "word-current", "word-pending");
      if (index === i) {
        const prev = currentElRef.current;
        if (prev && prev !== el) prev.classList.remove("word-current");
        el.classList.add("word-current");
        currentElRef.current = el;
      } else {
        el.classList.add(index < i ? "word-read" : "word-pending");
      }
    } else {
      if (currentElRef.current === wordElsRef.current.get(index)) currentElRef.current = null;
      wordElsRef.current.delete(index);
    }
  }, []);

  const computeElapsed = () =>
    accumulatedMsRef.current + (startedAtRef.current ? Date.now() - startedAtRef.current : 0);

  const syncStateNow = useCallback(() => {
    const elapsed = computeElapsed();
    const currentWpm = elapsed > 3000 ? wordsPerMinute(wordsReadRef.current, elapsed / 1000) : 0;
    const cursor = alignerRef.current.cursor;
    setCurrentIndex(Math.min(cursor, Math.max(words.length - 1, 0)));
    setWordsRead(wordsReadRef.current);
    setElapsedMs(elapsed);
    setWpm(currentWpm);
    onProgressRef.current?.({
      currentIndex: cursor,
      wordsRead: wordsReadRef.current,
      elapsedMs: elapsed,
      wpm: currentWpm,
      struggledWords: struggledRef.current.slice(),
      skippedWords: skippedRef.current,
    });
  }, [words.length]);

  useEffect(() => {
    if (!isListening) return;
    const id = window.setInterval(syncStateNow, SYNC_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [isListening, syncStateNow]);

  /** Repaint after the aligner moved the cursor forward. */
  const applyAdvance = useCallback(
    (from: number, advanced: number, matched: number) => {
      if (advanced <= 0) return;
      cascadeTimersRef.current.forEach(clearTimeout);
      cascadeTimersRef.current = [];

      const to = from + advanced;
      for (let k = 0; k < advanced; k++) {
        const wordIdx = from + k;
        const t = window.setTimeout(() => {
          paintWord(wordIdx, "read");
          if (wordIdx + 1 < words.length) paintWord(wordIdx + 1, "current");
        }, k * CASCADE_MS);
        cascadeTimersRef.current.push(t);
      }

      /**
       * Сверка после каскада. Каскад красит слова по таймерам, и если его
       * прервать (новая речь, перемотка, смена страницы), часть таймеров не
       * успевает отработать — на экране остаётся лишняя подсветка, хотя
       * курсор уже в другом месте. Здесь мы приводим DOM к тому, что реально
       * говорит выравниватель: ровно одно текущее слово, всё до него —
       * прочитано. Это дешёвая операция и она делает рассинхрон невозможным.
       */
      const reconcile = window.setTimeout(() => {
        const cursor = alignerRef.current.cursor;
        for (const [idx, el] of wordElsRef.current) {
          const want = idx < cursor ? "read" : idx === cursor ? "current" : "pending";
          const has =
            el.classList.contains("word-current") ? "current"
            : el.classList.contains("word-read") ? "read"
            : "pending";
          if (has !== want) paintWord(idx, want);
        }
      }, advanced * CASCADE_MS + 40);
      cascadeTimersRef.current.push(reconcile);

      wordsReadRef.current += matched;
      matchedOnPage.current += matched;
      skippedRef.current += advanced - matched;
      notifyCursor(to); // immediate — the prompt must not wait for the tick

      if (to >= words.length && !pageDoneRef.current) {
        pageDoneRef.current = true;
        cascadeTimersRef.current.push(window.setTimeout(
          () => {
            syncStateNow();
            onPageCompleteRef.current(matchedOnPage.current);
          },
          advanced * CASCADE_MS + 120,
        ));
      }
    },
    [words.length, paintWord, syncStateNow, notifyCursor],
  );

  function rememberStruggles(indices: number[]) {
    for (const index of indices) {
      const word = alignerRef.current.wordAt(index).toLocaleLowerCase().replace(/[^\p{L}\p{N}-]/gu, "");
      if (word.length >= 4 && !struggledRef.current.includes(word) && struggledRef.current.length < 30) {
        struggledRef.current.push(word);
      }
    }
  }

  // ── Speech events ──
  const handleResults = useCallback(
    (event: SpeechResultEventLike) => {
      let finalText = "";
      let interimText = "";
      for (let i = 0; i < event.results.length; i++) {
        const r = event.results[i];
        if (!r?.[0]) continue;
        if (r.isFinal) finalText += r[0].transcript + " ";
        else interimText += r[0].transcript + " ";
      }

      const before = alignerRef.current.cursor;
      const { advanced, matched, struggled, missed } = alignerRef.current.feed(finalText, interimText);
      rememberStruggles(struggled);
      if (advanced > 0) {
        applyAdvance(before, advanced, matched);
        stallCountRef.current = 0; // курсор пошёл — сбрасываем счётчик застревания
        clearMiss();
      } else if (finalText.trim()) {
        // Прочитано не то: подсвечиваем текущее слово красным. Ребёнок должен
        // понимать, ПОЧЕМУ курсор стоит, иначе он читает дальше в пустоту.
        if (missed) markMiss(alignerRef.current.cursor);
        // Речь была, но курсор не сдвинулся — возможное застревание.
        // Копим счётчик; политика решит, звать ли платный движок.
        stallCountRef.current += 1;
        const fb = sttFallbackRef.current;
        if (fb && stallCountRef.current >= STALL_NUDGE_AT) {
          stallCountRef.current = 0;
          // Отдаём последние слова вокруг курсора — контекст для распознавания.
          const cur = alignerRef.current.cursor;
          const recent: string[] = [];
          for (let i = cur; i < Math.min(cur + 3, words.length); i++) {
            recent.push(alignerRef.current.wordAt(i));
          }
          fb.onStall(recent);
        }
      }
    },
    [applyAdvance, words],
  );
  const handleResultsRef = useRef(handleResults);
  handleResultsRef.current = handleResults;

  const syncRef = useRef(syncStateNow);
  syncRef.current = syncStateNow;
  const beginRef = useRef<(() => void) | null>(null);
  const stopClock = () => {
    if (startedAtRef.current !== null) accumulatedMsRef.current += Date.now() - startedAtRef.current;
    startedAtRef.current = null;
  };

  useEffect(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    let rec: SpeechRecognitionLike;
    try { rec = new Ctor(); } catch {
      setSpeechError("Распознавание на этом устройстве недоступно.");
      return;
    }
    rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1; rec.lang = lang;
    let timer: number | undefined;
    let retries = 0;
    const fail = (message: string) => {
      window.clearTimeout(timer);
      wantListeningRef.current = false; listeningRef.current = false;
      stopClock(); setIsStarting(false); setIsListening(false); setSpeechError(message);
      syncRef.current();
      try { rec.stop(); } catch { /* Already stopped. */ }
    };
    function launch() {
      window.clearTimeout(timer);
      if (!wantListeningRef.current) return;
      setIsStarting(true);
      timer = window.setTimeout(() => fail("Микрофон не запустился. Проверь разрешение микрофона и попробуй ещё раз."), 10000);
      try { rec.start(); } catch { fail("Не удалось включить распознавание. Проверь доступ к микрофону и повтори."); }
    }
    rec.onstart = () => {
      if (!wantListeningRef.current) { try { rec.stop(); } catch { /* Stopped. */ } return; }
      window.clearTimeout(timer);
      alignerRef.current.beginRecognition();
      listeningRef.current = true; startedAtRef.current = Date.now();
      setIsStarting(false); setIsListening(true);
    };
    rec.onresult = event => {
      if (!wantListeningRef.current || !listeningRef.current) return;
      retries = 0;
      handleResultsRef.current(event);
    };
    rec.onend = () => {
      window.clearTimeout(timer); stopClock(); listeningRef.current = false;
      setIsListening(false); setIsStarting(false); syncRef.current();
      if (!wantListeningRef.current) return;
      if (++retries > 2) { fail("Распознавание остановилось. Можно попробовать снова или читать по словам."); return; }
      setIsStarting(true); timer = window.setTimeout(launch, RESTART_BACKOFF_MS);
    };
    rec.onerror = ({ error }) => {
      if (!wantListeningRef.current || error === "no-speech") return;
      const messages: Record<string, string> = {
        "not-allowed": "Разреши Bookser использовать микрофон в настройках браузера.",
        "service-not-allowed": "Браузер не разрешил распознавание речи. Проверь настройки диктовки и микрофона.",
        "audio-capture": "Микрофон недоступен. Проверь, подключён ли он и не занят ли звонком.",
        "language-not-supported": "В этом браузере нет распознавания для языка книги.",
        network: "Служба распознавания недоступна. Проверь соединение и попробуй снова.",
      };
      fail(messages[error] || "Распознавание остановилось. Попробуй включить микрофон ещё раз.");
    };
    recognitionRef.current = rec;
    beginRef.current = () => { if (wantListeningRef.current) return; retries = 0; setSpeechError(null); wantListeningRef.current = true; launch(); };
    return () => {
      window.clearTimeout(timer);
      wantListeningRef.current = false; listeningRef.current = false; stopClock();
      rec.onstart = rec.onresult = rec.onend = rec.onerror = null;
      try { rec.stop(); } catch { /* Already stopped. */ }
      beginRef.current = null; recognitionRef.current = null;
    };
  }, [lang]);

  const start = useCallback(() => { beginRef.current?.(); }, []);

  const pause = useCallback(() => {
    wantListeningRef.current = false;
    setIsStarting(false);
    if (startedAtRef.current) {
      accumulatedMsRef.current += Date.now() - startedAtRef.current;
      startedAtRef.current = null;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      /* noop */
    }
    listeningRef.current = false;
    setIsListening(false);
    syncStateNow();
  }, [syncStateNow]);

  const skipWord = useCallback(() => {
    const from = alignerRef.current.cursor;
    if (from >= words.length) return;
    alignerRef.current.seek(from + 1);
    alignerRef.current.dropPendingSpeech();
    applyAdvance(from, 1, 0);
    syncStateNow();
  }, [words.length, applyAdvance, syncStateNow]);

  const acceptPractice = useCallback((elapsedMs: number) => {
    const from = alignerRef.current.cursor;
    if (from >= words.length) return;
    accumulatedMsRef.current += Math.max(0, elapsedMs);
    alignerRef.current.seek(from + 1);
    applyAdvance(from, 1, 1);
    syncStateNow();
  }, [words.length, applyAdvance, syncStateNow]);

  const seek = useCallback(
    (index: number) => {
      cascadeTimersRef.current.forEach(clearTimeout);
      cascadeTimersRef.current = [];
      alignerRef.current.seek(index);
      alignerRef.current.dropPendingSpeech();
      const clamped = alignerRef.current.cursor;
      wordElsRef.current.forEach((_el, i) => {
        if (i !== clamped) paintWord(i, i < clamped ? "read" : "pending");
      });
      paintWord(clamped, "current");
      notifyCursor(clamped);
      syncStateNow();
    },
    [paintWord, syncStateNow, notifyCursor],
  );

  const feedExternal = useCallback(
    (text: string, recordedMs = 0) => {
      if (recordedMs > 0) accumulatedMsRef.current += recordedMs;
      const before = alignerRef.current.cursor;
      const { advanced, matched, struggled } = alignerRef.current.feedSegment(text);
      rememberStruggles(struggled);
      if (advanced > 0) {
        applyAdvance(before, advanced, matched);
        stallCountRef.current = 0;
        clearMiss();
      }
      syncStateNow();
    },
    [applyAdvance, syncStateNow],
  );

  /**
   * Снимает красную метку. Вызывается, как только курсор сдвинулся:
   * ребёнок исправился, и держать предупреждение больше незачем.
   */
  const clearMiss = useCallback(() => {
    if (missTimerRef.current) { clearTimeout(missTimerRef.current); missTimerRef.current = null; }
    const idx = missIndexRef.current;
    if (idx === null) return;
    missIndexRef.current = null;
    wordElsRef.current.get(idx)?.classList.remove("word-missed");
  }, []);

  /**
   * Помечает слово как прочитанное неверно. Метка снимается сама через
   * пару секунд: постоянный красный превратился бы в упрёк, а нам нужна
   * подсказка «попробуй ещё раз».
   */
  const markMiss = useCallback((index: number) => {
    if (missIndexRef.current === index) return; // уже помечено
    clearMiss();
    const el = wordElsRef.current.get(index);
    if (!el) return;
    missIndexRef.current = index;
    el.classList.add("word-missed");
    missTimerRef.current = window.setTimeout(() => {
      el.classList.remove("word-missed");
      missIndexRef.current = null;
    }, 2200);
  }, [clearMiss]);

  useEffect(() => {
    return () => { cascadeTimersRef.current.forEach(clearTimeout); if (missTimerRef.current) clearTimeout(missTimerRef.current); };
  }, []);

  return {
    currentIndex,
    wordsRead,
    wpm,
    elapsedMs,
    isListening,
    isSupported, isStarting, speechError, acceptPractice,
    subscribeCursor,
    getCursor,
    start,
    pause,
    skipWord,
    seek,
    feedExternal,
    registerWordEl,
  };
}
