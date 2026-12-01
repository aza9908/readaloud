/**
 * useSpeechReader — karaoke reading engine.
 *
 * Responsibilities are split deliberately:
 *   • VerifiedReadingCursor decides WHERE the cursor is.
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

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DeviceSpeech, deviceSpeechAvailable, speechLanguage } from "@/lib/deviceSpeech";
import { SpeechResults, type SpeechResultEvent } from "@/lib/speechResults";
import { wordsPerMinute } from "@/lib/alignment";

import { VerifiedReadingCursor, MIN_WORD_CONFIDENCE, UNKNOWN_WORD } from "@/lib/verifiedReading";

export interface SpeechReaderOptions {
  words: string[];
  lang: string;
  onPageComplete: (matchedOnPage: number) => void;
  onProgress?: (state: ProgressSnapshot) => void;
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
  device: DeviceSpeech | null;
  currentIndex: number;
  wordsRead: number;
  wpm: number;
  elapsedMs: number;
  isListening: boolean;
  isSupported: boolean;
  isStarting: boolean;
  engine: "browser" | "device";
  deviceStage: "model" | "microphone" | null;
  speechError: string | null;
  listeningHint: string | null;
  acceptPractice: (elapsedMs: number) => void;
  /** Live cursor — subscribe for instant updates, never throttled. */
  subscribeCursor: (fn: (index: number) => void) => () => void;
  getCursor: () => number;
  start: () => void;
  pause: () => void;
  useDevice: (() => void) | null;
  skipWord: () => void;
  seek: (index: number) => void;
  /**
   * Align a standalone recording. Optional duration counts microphone time for manual phrases.
   */
  feedExternal: (text: string, recordedMs?: number) => void;
  registerWordEl: (index: number, el: HTMLElement | null) => void;
}

const SYNC_INTERVAL_MS = 1000;
const RESTART_BACKOFF_MS = 250;

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onstart: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}
function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as
    | (new () => SpeechRecognitionLike)
    | null;
}

// A stalled browser service can acknowledge start() and then deliver no text at all.
const NATIVE_FIRST_WORD_MS = 6500;
const NATIVE_SPEECH_MS = 4000;
const NATIVE_IDLE_MS = 15000;

export function useSpeechReader(opts: SpeechReaderOptions): SpeechReaderApi {
  const { words, lang, onPageComplete, onProgress } = opts;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [wordsRead, setWordsRead] = useState(0);
  const [wpm, setWpm] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [listeningHint, setListeningHint] = useState<string | null>(null);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const supportsDevice = deviceSpeechAvailable();
  const device = useMemo(() => supportsDevice ? new DeviceSpeech(speechLanguage(lang)) : null, [supportsDevice, lang]);
  const isSupported = !!getSpeechRecognitionCtor() || supportsDevice;
  const [engine, setEngine] = useState<"browser" | "device">("browser");
  const [deviceStage, setDeviceStage] = useState<"model" | "microphone" | null>(null);

  const alignerRef = useRef<VerifiedReadingCursor>(new VerifiedReadingCursor());
  const pageWords = useRef(words);
  pageWords.current = words;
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
  const stalledNativeRef = useRef<(() => void) | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const accumulatedMsRef = useRef(0);
  const listeningRef = useRef(false);
  const wantListeningRef = useRef(false);
  const endRef = useRef<(() => void) | null>(null);
  const wordElsRef = useRef(new Map<number, HTMLElement>());
  const currentElRef = useRef<HTMLElement | null>(null);
  const pageEndTimer = useRef<number>();
  const followFrame = useRef<number>();
  const previewEnd = useRef(0);
  const followCursor = useCallback(() => {
    if (followFrame.current !== undefined) cancelAnimationFrame(followFrame.current);
    followFrame.current = requestAnimationFrame(() => {
      if (!listeningRef.current) return;
      const current = wordElsRef.current.get(previewEnd.current > alignerRef.current.cursor ? previewEnd.current : alignerRef.current.cursor) ?? currentElRef.current;
      if (!current || !current.isConnected) return;
      const top = Math.max(0, document.querySelector(".reader-toolbar")?.getBoundingClientRect().bottom ?? 0) + 8;
      const dock = document.querySelector(".reader-controls")?.getBoundingClientRect();
      const bottom = Math.min(window.innerHeight, dock && dock.bottom > top ? dock.top : window.innerHeight) - 8;
      const rect = current.getBoundingClientRect();
      if (bottom > top && (rect.top < top || rect.bottom > bottom)) {
        window.scrollBy({top: (rect.top + rect.bottom - top - bottom) / 2, behavior: "auto"});
      }
    });
  }, []);
  const paintPreview = useCallback((end: number) => {
    const start = alignerRef.current.cursor;
    for (let i = Math.min(start, previewEnd.current); i < Math.max(end, previewEnd.current); i++) {
      wordElsRef.current.get(i)?.classList.toggle("word-heard", i >= start && i < end);
    }
    wordElsRef.current.get(previewEnd.current)?.classList.remove("word-up-next");
    if (end > start) wordElsRef.current.get(end)?.classList.add("word-up-next");
    previewEnd.current = end;
    if (end > start) followCursor();
  }, [followCursor]);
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
    if (device?.setPassage(words)) alignerRef.current.beginRecognition();
    previewEnd.current = alignerRef.current.cursor;
    pageDoneRef.current = false;
    matchedOnPage.current = 0;
    clearTimeout(pageEndTimer.current);
    currentElRef.current = null;
    for (const [index, el] of wordElsRef.current) {
      el.classList.remove("word-read", "word-current", "word-pending", "word-missed", "word-heard", "word-up-next");
      el.classList.add(index === alignerRef.current.cursor ? "word-current" : "word-pending");
      if (index === alignerRef.current.cursor) currentElRef.current = el;
    }
    setCurrentIndex(alignerRef.current.cursor);
    notifyCursor(alignerRef.current.cursor);
  }, [words, device, notifyCursor]);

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
      el.classList.toggle("word-heard", index >= i && index < previewEnd.current);
      el.classList.toggle("word-up-next", index === previewEnd.current && index > i);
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
    (from: number, advanced: number, matched: number, skipped = 0) => {
      if (advanced <= 0) return;
      const to = from + advanced;
      // Paint the accepted phrase in this event. The cue and the page must always point at the same word.
      for (let i = from; i < to; i++) paintWord(i, "read");
      if (to < words.length) { paintWord(to, "current"); followCursor(); }

      wordsReadRef.current += matched;
      matchedOnPage.current += matched;
      skippedRef.current += skipped;
      notifyCursor(to); // immediate — the prompt must not wait for the tick

      if (to >= words.length && !pageDoneRef.current) {
        pageDoneRef.current = true;
        pageEndTimer.current = window.setTimeout(() => {
          syncStateNow();
          onPageCompleteRef.current(matchedOnPage.current);
        }, 0);
      }
    },
    [words.length, paintWord, syncStateNow, notifyCursor, followCursor],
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
  const handleTranscript = useCallback(
    (text: string, final: boolean) => {
      const cursor = alignerRef.current;
      if (!final) { paintPreview(cursor.preview(text)); return; }
      const before = cursor.cursor;
      paintPreview(before);
      const { advanced, matched, struggled, mismatch } = cursor.confirm(text);
      rememberStruggles(struggled);
      if (advanced) {
        applyAdvance(before, advanced, matched);
        stallCountRef.current = 0;
        setListeningHint(null);
        clearMiss();
      }
      if (mismatch) {
        if (mismatch !== UNKNOWN_WORD) markMiss(cursor.cursor);
        const target = cursor.wordAt(cursor.cursor).replace(/[^\p{L}\p{M}\p{N}]+$/gu, "");
        setListeningHint(mismatch === UNKNOWN_WORD ? "Слово не удалось разобрать. Повтори «" + target + "»."
          : "Слышу «" + mismatch + "». Повтори «" + target + "».");
        if (++stallCountRef.current >= 2) { stallCountRef.current = 0; stalledNativeRef.current?.(); }
      }
    },
    [applyAdvance, paintPreview],
  );
  const transcriptRef = useRef(handleTranscript);
  transcriptRef.current = handleTranscript;

  const syncRef = useRef(syncStateNow);
  syncRef.current = syncStateNow;
  const beginRef = useRef<(() => void) | null>(null);
  const stopClock = () => {
    if (startedAtRef.current !== null) accumulatedMsRef.current += Date.now() - startedAtRef.current;
    startedAtRef.current = null;
  };

  useEffect(() => {
    const Ctor = getSpeechRecognitionCtor();
    const language = speechLanguage(lang);
    const storageKey = "bookser.read-on-device." + language;
    let rec: SpeechRecognitionLike | null = null;
    if (Ctor) {
      try { rec = new Ctor(); } catch { /* Some web views expose an unusable constructor. */ }
    }
    let preferred = !rec && supportsDevice;
    try { preferred ||= supportsDevice && sessionStorage.getItem(storageKey) === "1"; } catch { /* Private tab. */ }
    let usingDevice = preferred;
    let active = true;
    let timer: number | undefined;
    let retries = 0;
    let watchdog: number | undefined;
    let results = new SpeechResults();
    setEngine(preferred ? "device" : "browser");
    setDeviceStage(null);
    setSpeechError(null);

    function stopCapture() {
      window.clearTimeout(timer);
      window.clearTimeout(watchdog);
      setListeningHint(null);
      paintPreview(alignerRef.current.cursor);
      wantListeningRef.current = false;
      listeningRef.current = false;
      stopClock();
      device?.stop();
      try { if (rec?.abort) rec.abort(); else rec?.stop(); } catch { /* Already stopped. */ }
      setDeviceStage(null);
      setIsStarting(false);
      setIsListening(false);
    }
    const fail = (message: string) => {
      if (!active) return;
      stopCapture();
      setSpeechError(message);
      syncRef.current();
    };
    function ready() {
      window.clearTimeout(timer);
      paintPreview(alignerRef.current.cursor);
      alignerRef.current.beginRecognition();
      listeningRef.current = true;
      startedAtRef.current = Date.now();
      setDeviceStage(null);
      setIsStarting(false);
      setIsListening(true);
      followCursor();
    }
    function startDevice() {
      if (!device) return;
      setEngine("device");
      setSpeechError(null);
      setIsStarting(true);
      let heard = false;
      void device.start({
        stage: setDeviceStage,
        voice: () => { heard = true; },
        listening: () => {
          ready();
          watchdog = window.setTimeout(() => {
            if (active && wantListeningRef.current) setListeningHint(heard ? "Голос слышен. Попробуй ещё раз прочитать выделенное слово." :
              "Пока не слышно слов. Проверь, какой микрофон выбран.");
          }, 6500);
        },
        transcript: (text, final) => {
          if (!active || !wantListeningRef.current || !listeningRef.current) return;
          if (text.trim()) clearTimeout(watchdog);
          transcriptRef.current(text, final);
        },
        failed: fail,
      }, pageWords.current);
    }
    function recover(message: string) {
      if (!device) { fail(message); return; }
      window.clearTimeout(timer);
      window.clearTimeout(watchdog);
      usingDevice = true; // Ignore any late native result or end event.
      stopClock();
      listeningRef.current = false;
      setIsListening(false);
      try { if (rec?.abort) rec.abort(); else rec?.stop(); } catch { /* The failed service may already be closed. */ }
      try { sessionStorage.setItem(storageKey, "1"); } catch { /* Session-only preference. */ }
      startDevice();
    }
    function launchNative() {
      window.clearTimeout(timer);
      if (!wantListeningRef.current || usingDevice) return;
      if (!rec) { recover("Распознавание речи недоступно в этом браузере."); return; }
      setIsStarting(true);
      timer = window.setTimeout(() => recover("Служба браузера не запустилась."), 10000);
      try { rec.start(); } catch (error) {
        if ((error as Error)?.name === "NotAllowedError") fail("Разреши Bookser использовать микрофон в настройках браузера.");
        else recover("Не удалось запустить службу распознавания браузера.");
      }
    }
    if (rec) {
      const native = rec;
      native.continuous = true; native.interimResults = true; native.maxAlternatives = 1; native.lang = lang;
      native.onstart = () => {
        if (!wantListeningRef.current || usingDevice) { try { native.stop(); } catch { /* Already stopped. */ } return; }
        results = new SpeechResults();
        ready();
        watchdog = window.setTimeout(() => {
          if (device && wantListeningRef.current && !usingDevice) recover("Служба браузера не передала речь.");
        }, NATIVE_FIRST_WORD_MS);
      };
      native.onspeechstart = () => {
        if (usingDevice || !wantListeningRef.current) return;
        clearTimeout(watchdog);
        if (device) watchdog = window.setTimeout(() => recover("Служба браузера не передала слова."), NATIVE_SPEECH_MS);
      };
      native.onresult = event => {
        if (usingDevice || !wantListeningRef.current || !listeningRef.current) return;
        const { utterances, interim } = results.read(event, MIN_WORD_CONFIDENCE);
        const before = alignerRef.current.cursor;
        if (utterances.some(Boolean) || interim) retries = 0;
        for (const text of utterances) {
          if (text === UNKNOWN_WORD && device) { recover("Браузер не подтвердил услышанные слова."); return; }
          transcriptRef.current(text, true);
        }
        if (interim) transcriptRef.current(interim, false);
        if (device && !usingDevice && (alignerRef.current.cursor > before || previewEnd.current > before)) {
          clearTimeout(watchdog);
          watchdog = window.setTimeout(() => recover("Служба браузера перестала передавать слова."), NATIVE_IDLE_MS);
        }
      };
      native.onend = () => {
        if (usingDevice) return;
        window.clearTimeout(watchdog);
        window.clearTimeout(timer); stopClock(); listeningRef.current = false;
        setIsListening(false); setIsStarting(false); syncRef.current();
        if (!wantListeningRef.current) return;
        if (++retries > 2) { recover("Служба распознавания остановилась."); return; }
        setIsStarting(true);
        timer = window.setTimeout(launchNative, RESTART_BACKOFF_MS);
      };
      native.onerror = ({ error }) => {
        if (usingDevice || !wantListeningRef.current || error === "no-speech") return;
        if (error === "not-allowed") { fail("Разреши Bookser использовать микрофон в настройках браузера."); return; }
        if (error === "audio-capture") { recover("Микрофон недоступен. Проверь подключение и заверши звонок, если он идёт."); return; }
        recover("Служба распознавания браузера недоступна.");
      };
    }
    stalledNativeRef.current = () => {
      if (device && !usingDevice && wantListeningRef.current) recover("Не удалось распознать слова на странице.");
    };
    beginRef.current = () => {
      if (wantListeningRef.current) return;
      wantListeningRef.current = true; retries = 0; stallCountRef.current = 0; setSpeechError(null);
      if (usingDevice) startDevice();
      else { device?.prepare(); launchNative(); }
    };
    endRef.current = stopCapture;
    return () => {
      active = false;
      window.clearTimeout(watchdog);
      window.clearTimeout(timer);
      wantListeningRef.current = false; listeningRef.current = false; stopClock();
      if (rec) {
        rec.onspeechstart = rec.onstart = rec.onresult = rec.onend = rec.onerror = null;
        try { rec.stop(); } catch { /* Already stopped. */ }
      }
      device?.dispose();
      stalledNativeRef.current = endRef.current = beginRef.current = null;
    };
  }, [lang, supportsDevice, device, followCursor, paintPreview]);

  const start = useCallback(() => { beginRef.current?.(); }, []);
  const pause = useCallback(() => {
    endRef.current?.();
    syncStateNow();
  }, [syncStateNow]);

  const skipWord = useCallback(() => {
    const from = alignerRef.current.cursor;
    if (from >= words.length) return;
    paintPreview(from);
    alignerRef.current.seek(from + 1);
    applyAdvance(from, alignerRef.current.cursor - from, 0, 1);
    syncStateNow();
  }, [words.length, applyAdvance, syncStateNow]);

  const acceptPractice = useCallback((elapsedMs: number) => {
    const from = alignerRef.current.cursor;
    if (from >= words.length) return;
    accumulatedMsRef.current += Math.max(0, elapsedMs);
    alignerRef.current.seek(from + 1);
    applyAdvance(from, alignerRef.current.cursor - from, 1);
    syncStateNow();
  }, [words.length, applyAdvance, syncStateNow]);

  const seek = useCallback(
    (index: number) => {
      clearTimeout(pageEndTimer.current);
      paintPreview(alignerRef.current.cursor);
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
    [paintWord, paintPreview, syncStateNow, notifyCursor],
  );

  const feedExternal = useCallback(
    (text: string, recordedMs = 0) => {
      if (recordedMs > 0) accumulatedMsRef.current += recordedMs;
      handleTranscript(text, true);
      syncStateNow();
    },
    [handleTranscript, syncStateNow],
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
    return () => { clearTimeout(pageEndTimer.current); if (followFrame.current !== undefined) cancelAnimationFrame(followFrame.current); if (missTimerRef.current) clearTimeout(missTimerRef.current); };
  }, []);

  return {
    device,
    currentIndex,
    wordsRead,
    wpm,
    elapsedMs,
    isListening,
    isSupported, isStarting, engine, deviceStage, speechError, listeningHint, acceptPractice,
    subscribeCursor,
    getCursor,
    useDevice: device && engine === "browser" ? () => stalledNativeRef.current?.() : null,
    start,
    pause,
    skipWord,
    seek,
    feedExternal,
    registerWordEl,
  };
}
