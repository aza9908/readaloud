/**
 * useSpeechReader — karaoke reading engine.
 *
 * Responsibilities are split deliberately:
 *   • VerifiedReadingCursor decides WHERE the cursor is.
 *     It is pure and unit-tested (test/readerChanges.test.mjs).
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

import { isProfane } from "../../server/profanity.mjs";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DeviceSpeech, deviceSpeechAvailable, speechLanguage } from "@/lib/deviceSpeech";
import { canRecordWave } from "@/lib/recordWave";
import { EXPECTED_WORDS } from "@/lib/expectedWords";
import { ServerReading } from "@/lib/serverReading";
import { LOCAL_DATA } from "@/lib/localData";
import { fallsBackFromServer, prefersServerReading, serverDownKey } from "@/lib/readingEngine";
import { SpeechResults, localRecognitionConstructor, type LocalSpeechRecognition } from "@/lib/speechResults";
import { wordsPerMinute } from "@/lib/alignment";
import { ReadingFocus, type HeardTiming } from "@/lib/readingFocus";
import { PredictiveFocus } from "@/lib/predictiveFocus";
import type { Nucleus } from "@/lib/syllableTracker";

import { VerifiedReadingCursor, MIN_WORD_CONFIDENCE, UNKNOWN_WORD } from "@/lib/verifiedReading";

export interface SpeechReaderOptions {
  words: string[];
  lang: string;
  serverEnabled: boolean;
  onPageComplete: () => void;
  onWordsVerified: (indices: number[]) => number;
  onProgress?: (state: ProgressSnapshot) => void;
}

export interface ReadingIssue { index: number; word: string; attempts: number }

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
  engine: "browser" | "device" | "server";
  deviceStage: "model" | "microphone" | null;
  speechError: string | null;
  listeningHint: string | null;
  issue: ReadingIssue | null;
  pauseForGuide: (paused: boolean) => void;
  deviceDownloadMB: number;
  acceptPractice: (elapsedMs: number) => void;
  /** Live cursor — subscribe for instant updates, never throttled. */
  subscribeCursor: (fn: (index: number) => void) => () => void;
  getCursor: () => number;
  start: () => void;
  pause: () => void;
  useDevice: (() => void) | null;
  skipWord: () => void;
  skipPage: () => void;
  seek: (index: number) => void;
  registerWordEl: (index: number, el: HTMLElement | null) => void;
}

const SYNC_INTERVAL_MS = 1000;

// Build switches for the predictive focus and the gliding highlight ("0" off, "1" on; unset: the
// defaults in PredictiveFocus.tuning / FOCUS_GLIDE). Each key is read on its own.
const predictiveSwitch = import.meta.env.VITE_PREDICTIVE_FOCUS;
if (predictiveSwitch === "0" || predictiveSwitch === "1") PredictiveFocus.tuning.enabled = Number(predictiveSwitch);
/** The purple highlight glides between words (one overlay element moved by a CSS transform). */
const FOCUS_GLIDE = import.meta.env.VITE_FOCUS_GLIDE !== "0";
const RESTART_BACKOFF_MS = 250;

// A stalled browser service can acknowledge start() and then deliver no text at all.
const NATIVE_FIRST_WORD_MS = 6500;
const NATIVE_SPEECH_MS = 4000;
const NATIVE_IDLE_MS = 15000;

export function useSpeechReader(opts: SpeechReaderOptions): SpeechReaderApi {
  const { words, lang, serverEnabled, onPageComplete, onWordsVerified, onProgress } = opts;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [wordsRead, setWordsRead] = useState(0);
  const [wpm, setWpm] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [listeningHint, setListeningHint] = useState<string | null>(null);
  const [issue, setIssue] = useState<ReadingIssue | null>(null);
  const issueRef = useRef<ReadingIssue | null>(null);
  const pauseInputRef = useRef<((paused: boolean) => void) | null>(null);
  const guideSpeakingRef = useRef(false);
  const verifiedRef = useRef(onWordsVerified);
  verifiedRef.current = onWordsVerified;
  const [speechError, setSpeechError] = useState<string | null>(null);
  const language = speechLanguage(lang);
  const supportsDevice = language !== "kk" && deviceSpeechAvailable();
  const device = useMemo(() => supportsDevice ? new DeviceSpeech(language) : null, [supportsDevice, language]);
  const server = useMemo(() => serverEnabled && canRecordWave() ? new ServerReading(language) : null, [serverEnabled, language]);
  const isSupported = !!server || (language !== "kk" && (supportsDevice || !!localRecognitionConstructor()));
  const [engine, setEngine] = useState<SpeechReaderApi["engine"]>("browser");
  const [deviceDownloadMB, setDeviceDownloadMB] = useState(0);
  const [deviceStage, setDeviceStage] = useState<"model" | "microphone" | null>(null);

  const alignerRef = useRef<VerifiedReadingCursor>(new VerifiedReadingCursor());
  const focusRef = useRef<ReadingFocus>(new ReadingFocus(alignerRef.current));
  const wordsReadRef = useRef(0);
  const skippedRef = useRef(0);
  /** Words the child struggled on this session (deduped, capped). */
  const struggledRef = useRef<string[]>([]);
  /** Подряд идущие такты речи без движения курсора — сигнал застревания. */
  const stallCountRef = useRef(0);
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
  const followCursor = useCallback(() => {
    if (followFrame.current !== undefined) cancelAnimationFrame(followFrame.current);
    followFrame.current = requestAnimationFrame(() => {
      if (!listeningRef.current) return;
      const current = currentElRef.current;
      if (!current || !current.isConnected) return;
      const top = Math.max(0, document.querySelector(".reader-toolbar")?.getBoundingClientRect().bottom ?? 0) + 8;
      const dock = document.querySelector(".reader-controls")?.getBoundingClientRect();
      const bottom = Math.min(window.innerHeight, dock && dock.bottom > top ? dock.top : window.innerHeight) - 8;
      const rect = current.getBoundingClientRect();
      if (bottom > top && (rect.top < top || rect.bottom > bottom)) {
        window.scrollBy({top: rect.top < top ? rect.top - top : rect.bottom - bottom, behavior: "instant"});
      }
    });
  }, []);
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

  // ── Microphone meter: shows the child (and the parent) that the voice is reaching the reader.
  // Written straight to a CSS variable once per frame, never through React state.
  const levelFrame = useRef<number>();
  const levelValue = useRef(0);
  const showLevel = useCallback((level: number) => {
    levelValue.current = Math.max(level, levelValue.current * 0.85);
    if (levelFrame.current !== undefined) return;
    levelFrame.current = requestAnimationFrame(() => {
      levelFrame.current = undefined;
      document.querySelector<HTMLElement>(".reader-mic-level")?.style.setProperty("--mic", levelValue.current.toFixed(2));
    });
  }, []);

  // ── Instant feedback, as in Google Read Along: a word the recogniser has just heard lights up
  // at once from the partial result. Credit and coins still come only from verified words.
  const heardRef = useRef<HTMLElement[]>([]);
  // The focus rule (which heard words move it, forward only within a phrase, settling on the
  // verified cursor) lives in ReadingFocus, shared with the latency harnesses.
  const shownFocusRef = useRef(0);
  const paintFocus = useCallback((index: number) => {
    const aligner = alignerRef.current;
    shownFocusRef.current = index;
    for (const el of heardRef.current) el.classList.remove("word-heard");
    heardRef.current = [];
    for (let i = aligner.cursor; i < index; i++) {
      const el = wordElsRef.current.get(i);
      if (el) { el.classList.add("word-heard"); heardRef.current.push(el); }
    }
    // The purple focus moves on as soon as the word is heard, like Read Along; it is the only
    // highlight. Credit still waits for verification.
    if (index < words.length) { paintWord(index, "current"); followCursor(); }
  }, [words.length]);
  const showHeard = useCallback((spoken: string[], settle = false, timing?: HeardTiming) => {
    paintFocus(focusRef.current.heard(spoken, settle, timing));
  }, [paintFocus]);
  // A syllable heard on the device: the predictive focus may move one word on. Only DOM classes
  // change, and only when the shown word changes (a few times a second, never per audio frame).
  const showNucleus = useCallback((nucleus: Nucleus) => {
    const index = focusRef.current.nucleus(nucleus);
    if (index !== shownFocusRef.current) paintFocus(index);
  }, [paintFocus]);
  // Each microphone block (~21 ms): a word whose last syllable has faded may be passed now.
  const showTick = useCallback((time: number) => {
    if (!PredictiveFocus.tuning.passDelay) return;
    const index = focusRef.current.tick(time);
    if (index !== shownFocusRef.current) paintFocus(index);
  }, [paintFocus]);

  // ── Page load: the aligner drops speech from the previous page ──
  useLayoutEffect(() => {
    alignerRef.current.setPage(words, 0);
    focusRef.current.setPage(words, language);
    shownFocusRef.current = 0;
    for (const el of heardRef.current) el.classList.remove("word-heard");
    heardRef.current = [];
    if (device?.resetReading() || server?.resetReading()) alignerRef.current.beginRecognition();
    setListeningHint(null);
    issueRef.current = null;
    setIssue(null);
    pageDoneRef.current = false;
    clearTimeout(pageEndTimer.current);
    currentElRef.current = null;
    for (const [index, el] of wordElsRef.current) {
      el.classList.remove("word-read", "word-current", "word-pending", "word-error", "word-verified", "word-skipped");
      el.removeAttribute("aria-current");
      if (index === alignerRef.current.cursor) {
        el.classList.add("word-current");
        el.setAttribute("aria-current", "true");
        currentElRef.current = el;
        glideTo(el);
      } else el.classList.add("word-pending");
    }
    setCurrentIndex(alignerRef.current.cursor);
    notifyCursor(alignerRef.current.cursor);
  }, [words, language, device, server, notifyCursor]);

  // ── The gliding highlight: one overlay element per reading surface, moved with a CSS transform
  // to the word that holds word-current, so even a late or corrected move slides instead of
  // jumping. The overlay shows only while its word still holds word-current (CSS :has), so a path
  // that forgets to move it falls back to the plain highlight, never to two highlights.
  // The overlay is measured on each move and again when its word or the text changes size (fonts
  // arriving, A−/A+, syllables, rotation), so it never keeps a stale width over the next word.
  const glideRef = useRef<{ el: HTMLElement; target?: HTMLElement; top?: number; watch?: ResizeObserver } | null>(null);
  const glideFrame = useRef<number>();
  const glideTo = useCallback((target: HTMLElement) => {
    if (!FOCUS_GLIDE) return;
    if (glideFrame.current !== undefined) cancelAnimationFrame(glideFrame.current);
    glideFrame.current = requestAnimationFrame(() => {
      glideFrame.current = undefined;
      const canvas = target.isConnected ? target.closest<HTMLElement>(".reading-canvas") : null;
      if (!canvas) return;
      let glide = glideRef.current;
      if (!glide || glide.el.parentElement !== canvas) {
        glide?.el.remove();
        glide?.watch?.disconnect();
        const el = document.createElement("div");
        el.className = "focus-glide";
        el.setAttribute("aria-hidden", "true");
        canvas.prepend(el);
        canvas.classList.add("has-focus-glide");
        glide = glideRef.current = { el };
        if (typeof ResizeObserver !== "undefined") {
          const current = glide;
          current.watch = new ResizeObserver(() => { if (current.target?.isConnected) glideTo(current.target); });
          current.watch.observe(canvas);
        }
      }
      const box = canvas.getBoundingClientRect(), rect = target.getBoundingClientRect();
      const x = rect.left - box.left - canvas.clientLeft, y = rect.top - box.top - canvas.clientTop;
      // A move to another line jumps (a diagonal slide across the text looks wrong).
      const jump = glide.top === undefined || Math.abs(y - glide.top) > rect.height / 2;
      glide.el.dataset.jump = jump ? "true" : "false";
      glide.el.style.width = `${rect.width}px`;
      glide.el.style.height = `${rect.height}px`;
      glide.el.style.transform = `translate(${x}px, ${y}px)`;
      glide.top = y;
      if (glide.target !== target) {
        if (glide.target) glide.watch?.unobserve(glide.target);
        glide.target?.removeAttribute("data-glide");
        target.setAttribute("data-glide", "");
        glide.target = target;
        glide.watch?.observe(target);
      }
    });
  }, []);

  // ── DOM highlighting, with a strict single-cursor invariant ──
  const paintWord = useCallback((index: number, state: "read" | "current" | "pending") => {
    const el = wordElsRef.current.get(index);
    if (!el) return;
    if (state === "current") {
      if (currentElRef.current === el) return;
      const prev = currentElRef.current;
      if (prev) {
        prev.classList.remove("word-current");
        prev.removeAttribute("aria-current");
        const pi = Number(prev.dataset.wordIndex ?? -1);
        prev.classList.add(
          pi > -1 && pi < alignerRef.current.cursor ? "word-read" : "word-pending",
        );
      }
      el.classList.remove("word-read", "word-pending");
      el.classList.add("word-current");
      el.setAttribute("aria-current", "true");
      currentElRef.current = el;
      glideTo(el);
      return;
    }
    if (currentElRef.current === el) currentElRef.current = null;
    el.classList.remove("word-read", "word-current", "word-pending");
    el.classList.add(`word-${state}`);
    el.removeAttribute("aria-current");
  }, []);

  const registerWordEl = useCallback((index: number, el: HTMLElement | null) => {
    if (el) {
      wordElsRef.current.set(index, el);
      const i = alignerRef.current.cursor;
      el.removeAttribute("aria-current");
      el.classList.remove("word-read", "word-current", "word-pending");
      el.classList.toggle("word-error", issueRef.current?.index === index);
      if (index === i) {
        const prev = currentElRef.current;
        if (prev && prev !== el) {
          prev.classList.remove("word-current");
          prev.removeAttribute("aria-current");
        }
        el.setAttribute("aria-current", "true");
        el.classList.add("word-current");
        currentElRef.current = el;
        glideTo(el);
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
    (from: number, advanced: number, matched: number, skipped: number | number[] = 0) => {
      if (advanced <= 0) return;
      const to = from + advanced;
      // Paint the accepted phrase in this event. The cue and the page must always point at the same word.
      const verified: number[] = [];
      // Words the engine skipped to follow the child: shown as skipped, never credited.
      const passed = Array.isArray(skipped) ? new Set(skipped) : undefined;
      for (let i = from; i < to; i++) {
        paintWord(i, "read");
        const element = wordElsRef.current.get(i);
        element?.classList.remove("word-error", "word-skipped");
        if (passed?.has(i)) { element?.classList.add("word-skipped"); continue; }
        if (verified.length < matched && /[\p{L}\p{N}]/u.test(words[i] ?? "")) {
          element?.classList.add("word-verified");
          verified.push(i);
        } else if (!passed && (skipped as number) > 0 && /[\p{L}\p{N}]/u.test(words[i] ?? "")) {
          element?.classList.add("word-skipped");
        }
      }
      if (to < words.length) { paintWord(to, "current"); followCursor(); }

      if (verified.length) wordsReadRef.current += verifiedRef.current(verified);
      skippedRef.current += Array.isArray(skipped) ? skipped.length : skipped;
      notifyCursor(to); // immediate — the prompt must not wait for the tick

      if (to >= words.length && !pageDoneRef.current) {
        pageDoneRef.current = true;
        pageEndTimer.current = window.setTimeout(() => {
          syncStateNow();
          onPageCompleteRef.current();
        }, 0);
      }
    },
    [words, paintWord, syncStateNow, notifyCursor, followCursor],
  );

  /** A word passed over after two misses was then heard exactly: shown and credited as read. */
  function creditLate(indices: number[]) {
    for (const index of indices) {
      const element = wordElsRef.current.get(index);
      element?.classList.remove("word-skipped", "word-error");
      element?.classList.add("word-verified");
    }
    wordsReadRef.current += verifiedRef.current(indices);
    skippedRef.current = Math.max(0, skippedRef.current - indices.length);
  }

  function rememberStruggles(indices: number[]) {
    for (const index of indices) {
      const word = alignerRef.current.wordAt(index).toLocaleLowerCase().replace(/[^\p{L}\p{N}-]/gu, "");
      // A swear word is never banked, even when a book prints it.
      if (word.length >= 4 && !isProfane(word) && !struggledRef.current.includes(word) && struggledRef.current.length < 30) {
        struggledRef.current.push(word);
      }
    }
  }

  // ── Speech events ──
  const handleTranscript = useCallback(
    (text: string, final: boolean, streaming = false) => {
      if (guideSpeakingRef.current) return false;
      const cursor = alignerRef.current;
      if (!final && !streaming) {
        // Browser and on-device partial results move the focus at once too (they used to wait for
        // the final result); nothing is credited from a partial.
        cursor.preview(text);
        if (text.trim()) showHeard(text.trim().split(/\s+/u));
        return;
      }
      const before = cursor.cursor;
      const { advanced, matched, struggled, mismatch, accepted, skipped, recovered } = cursor.confirm(text, final);
      rememberStruggles([...struggled, ...skipped]);
      if (recovered.length) creditLate(recovered);
      if (advanced) {
        issueRef.current = null; setIssue(null);
        applyAdvance(before, advanced, matched, skipped);
        stallCountRef.current = 0;
        setListeningHint(null);
      }
      if (mismatch) {
        const target = cursor.wordAt(cursor.cursor).replace(/[^\p{L}\p{M}\p{N}]+$/gu, "");
        const attempts = issueRef.current?.index === cursor.cursor ? issueRef.current.attempts + 1 : 1;
        const next = { index: cursor.cursor, word: target, attempts };
        issueRef.current = next;
        setIssue(next);
        wordElsRef.current.get(next.index)?.classList.add("word-error");
        const retry = "Повтори «" + target + "».";
        setListeningHint((mismatch === UNKNOWN_WORD ? "Слово не удалось разобрать. " : "Слышу «" + mismatch + "». ") + retry);
        if (++stallCountRef.current >= 2) { stallCountRef.current = 0; stalledNativeRef.current?.(); }
      }
      // A final result settles the focus on the verified cursor (the server engine does this
      // itself after the final; the browser and device engines rely on this line).
      if (final && !streaming) showHeard([], true);
      return accepted;
    },
    [applyAdvance, showHeard],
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
    const Ctor = language === "kk" ? null : localRecognitionConstructor();
    const storageKey = "bookser.read-on-device." + language;
    let rec: LocalSpeechRecognition | null = null;
    if (Ctor) {
      try {
        const candidate = new Ctor();
        candidate.processLocally = true;
        rec = candidate;
      } catch { /* Some web views expose an unusable constructor. */ }
    }
    let preferred = supportsDevice && (!rec || language !== "en");
    try { preferred ||= supportsDevice && sessionStorage.getItem(storageKey) === "1"; } catch { /* Private tab. */ }
    let serverDown = false;
    try { serverDown = sessionStorage.getItem(serverDownKey(language)) === "1"; } catch { /* Private tab. */ }
    const preferServer = server && prefersServerReading(language, { localData: LOCAL_DATA, serverDown });
    let mode: SpeechReaderApi["engine"] = preferServer ? "server" : preferred ? "device" : rec ? "browser" : server ? "server" : "browser";
    let active = true;
    let timer: number | undefined;
    let retries = 0;
    let watchdog: number | undefined;
    let results = new SpeechResults();
    let fellBackFromServer = false;
    let serverGone = false;
    setEngine(mode);
    setDeviceStage(null);
    setSpeechError(null);

    function stopCapture() {
      window.clearTimeout(timer);
      window.clearTimeout(watchdog);
      setListeningHint(null);
      alignerRef.current.beginRecognition();
      showHeard([], true);
      wantListeningRef.current = false;
      listeningRef.current = false;
      stopClock();
      device?.stop();
      server?.stop();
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
      alignerRef.current.beginRecognition();
      listeningRef.current = true;
      startedAtRef.current = Date.now();
      setDeviceStage(null);
      setIsStarting(false);
      setIsListening(true);
      followCursor();
    }
    function startServer() {
      if (!server) return;
      mode = "server";
      clearTimeout(watchdog);
      clearTimeout(timer);
      stopClock();
      listeningRef.current = false;
      device?.stop();
      try { if (rec?.abort) rec.abort(); else rec?.stop(); } catch { /* Already stopped. */ }
      setEngine(mode);
      setIsListening(false);
      setIsStarting(true);
      setDeviceStage("microphone");
      // A new capture starts its audio clock at zero: the prediction starts again on the cursor.
      focusRef.current.restart();
      // Microphone check: if no voice reaches us, say so instead of silently waiting.
      let voiceHeard = false;
      watchdog = window.setTimeout(() => {
        if (active && wantListeningRef.current && !voiceHeard) setListeningHint("Пока не слышно голоса. Проверь, что микрофон подключён и выбран, и говори чуть громче.");
      }, 6500);
      void server.start({
        ready,
        voice: () => { voiceHeard = true; setListeningHint(null); },
        tentative: (words, settle, timing) => { if (wantListeningRef.current && listeningRef.current) showHeard(words, settle, timing); },
        nucleus: nucleus => { if (wantListeningRef.current && listeningRef.current && !guideSpeakingRef.current) showNucleus(nucleus); },
        tick: time => { if (wantListeningRef.current && listeningRef.current && !guideSpeakingRef.current) showTick(time); },
        level: showLevel,
        // Text-aware decoding: the server is told which page words to expect. The word before the
        // cursor is included because its audio is prepended as context for a word read alone.
        expected: () => {
          const cursor = alignerRef.current.cursor;
          const from = Math.max(0, cursor - 1);
          return Array.from({ length: EXPECTED_WORDS + 1 }, (_, i) => alignerRef.current.wordAt(from + i));
        },
        transcript: (text, final) => {
          if (wantListeningRef.current && listeningRef.current) return transcriptRef.current(text, final, true);
        },
        failed: (message, canFallback) => {
          if (!active || !wantListeningRef.current) return;
          // A network hiccup: reconnect to the server once. Falling back to the on-device model
          // meant downloading the book's language (hundreds of MB) in the middle of reading.
          if (canFallback && !fellBackFromServer) {
            fellBackFromServer = true;
            server.stop();
            window.setTimeout(() => { if (active && wantListeningRef.current) startServer(); }, 800);
          } else if (canFallback && fallsBackFromServer(language) && (rec || device)) leaveServer(message);
          else fail(message);
        },
      });
    }
    /** The server is unreachable twice in a row: go on with the browser or device recogniser (English). */
    function leaveServer(message: string) {
      try { sessionStorage.setItem(serverDownKey(language), "1"); } catch { /* Session-only preference. */ }
      serverGone = true;
      server?.stop();
      clearTimeout(watchdog);
      setListeningHint(null);
      if (!rec) { recover(message); return; }
      mode = "browser";
      stopClock();
      alignerRef.current.beginRecognition();
      listeningRef.current = false;
      setEngine(mode);
      setIsListening(false);
      launchNative();
    }
    function startDevice() {
      if (!device) return;
      setEngine("device");
      setSpeechError(null);
      setIsStarting(true);
      let heard = false;
      const deliver = (text: string, final: boolean, streaming: boolean) => {
        if (!active || !wantListeningRef.current || !listeningRef.current) return;
        if (text.trim()) clearTimeout(watchdog);
        return transcriptRef.current(text, final, streaming);
      };
      void device.start({
        stage: setDeviceStage,
        size: setDeviceDownloadMB,
        voice: () => { heard = true; },
        listening: () => {
          ready();
          watchdog = window.setTimeout(() => {
            if (active && wantListeningRef.current) setListeningHint(heard ? "Голос слышен. Попробуй ещё раз прочитать выделенное слово." :
              "Пока не слышно слов. Проверь, какой микрофон выбран.");
          }, 6500);
        },
        transcript: (text, final) => deliver(text, final, false),
        reading: (text, final) => deliver(text, final, true),
        failed: (message, reason) => {
          if (server && reason === "model" && !fellBackFromServer) startServer();
          else fail(message);
        },
      });
    }
    function recover(message: string) {
      if (!device) { if (server && !serverGone) startServer(); else fail(message); return; }
      window.clearTimeout(timer);
      window.clearTimeout(watchdog);
      mode = "device";
      stopClock();
      alignerRef.current.beginRecognition();
      listeningRef.current = false;
      setIsListening(false);
      try { if (rec?.abort) rec.abort(); else rec?.stop(); } catch { /* The failed service may already be closed. */ }
      try { sessionStorage.setItem(storageKey, "1"); } catch { /* Session-only preference. */ }
      startDevice();
    }
    function launchNative() {
      window.clearTimeout(timer);
      if (!wantListeningRef.current || mode !== "browser" || guideSpeakingRef.current) return;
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
        if (!wantListeningRef.current || mode !== "browser" || guideSpeakingRef.current) { try { native.abort?.(); } catch { /* Already stopped. */ } return; }
        results = new SpeechResults();
        ready();
        watchdog = window.setTimeout(() => {
          if ((device || server) && wantListeningRef.current && mode === "browser") recover("Служба браузера не передала речь.");
        }, NATIVE_FIRST_WORD_MS);
      };
      native.onspeechstart = () => {
        if (mode !== "browser" || !wantListeningRef.current || guideSpeakingRef.current) return;
        clearTimeout(watchdog);
        if (device || server) watchdog = window.setTimeout(() => recover("Служба браузера не передала слова."), NATIVE_SPEECH_MS);
      };
      native.onresult = event => {
        if (mode !== "browser" || !wantListeningRef.current || !listeningRef.current || guideSpeakingRef.current) return;
        const { utterances, interim } = results.read(event, MIN_WORD_CONFIDENCE);
        const before = alignerRef.current.cursor;
        if (utterances.some(Boolean) || interim) retries = 0;
        for (const text of utterances) {
          if (text === UNKNOWN_WORD && (device || server)) { recover("Браузер не подтвердил услышанные слова."); return; }
          transcriptRef.current(text, true);
        }
        if (interim) transcriptRef.current(interim, false);
        if ((device || server) && (alignerRef.current.cursor > before || interim)) {
          clearTimeout(watchdog);
          watchdog = window.setTimeout(() => recover("Служба браузера перестала передавать слова."), NATIVE_IDLE_MS);
        }
      };
      native.onend = () => {
        if (mode !== "browser" || guideSpeakingRef.current) return;
        window.clearTimeout(watchdog);
        window.clearTimeout(timer); stopClock(); listeningRef.current = false;
        setIsListening(false); setIsStarting(false); syncRef.current();
        if (!wantListeningRef.current) return;
        if (++retries > 2) { recover("Служба распознавания остановилась."); return; }
        setIsStarting(true);
        timer = window.setTimeout(launchNative, RESTART_BACKOFF_MS);
      };
      native.onerror = ({ error }) => {
        if (mode !== "browser" || !wantListeningRef.current || guideSpeakingRef.current || error === "no-speech") return;
        if (error === "not-allowed") { fail("Разреши Bookser использовать микрофон в настройках браузера."); return; }
        if (error === "audio-capture") { recover("Микрофон недоступен. Проверь подключение и заверши звонок, если он идёт."); return; }
        recover("Служба распознавания браузера недоступна.");
      };
    }
    stalledNativeRef.current = () => {
      if ((device || server) && mode === "browser" && wantListeningRef.current) recover("Не удалось распознать слова на странице.");
    };
    beginRef.current = () => {
      // Starting while Shyraq is still talking used to be ignored, so reading never began.
      // Start now; the microphone stays paused until he finishes, then listening resumes.
      if (wantListeningRef.current) return;
      wantListeningRef.current = true; retries = 0; stallCountRef.current = 0; setSpeechError(null);
      if (mode === "server") startServer();
      else if (mode === "device") startDevice();
      else { device?.prepare(); launchNative(); }
      if (guideSpeakingRef.current) { device?.pauseInput(true); server?.pauseInput(true); }
    };
    pauseInputRef.current = paused => {
      if (guideSpeakingRef.current === paused) return;
      guideSpeakingRef.current = paused;
      device?.pauseInput(paused);
      server?.pauseInput(paused);
      alignerRef.current.beginRecognition();
      // The phrase in progress is dropped with the paused input: a focus left ahead of the cursor
      // would never be confirmed, so it goes back to the verified word.
      showHeard([], true);
      if (!wantListeningRef.current) return;
      if (paused) {
        window.clearTimeout(watchdog);
        window.clearTimeout(timer);
        stopClock();
        if (mode === "browser") {
          listeningRef.current = false;
          try { if (rec?.abort) rec.abort(); else rec?.stop(); } catch { /* Already stopped. */ }
        }
      } else if (mode === "browser") launchNative();
      else if (listeningRef.current) startedAtRef.current = Date.now();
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
      server?.stop();
      guideSpeakingRef.current = false;
      pauseInputRef.current = null;
      stalledNativeRef.current = endRef.current = beginRef.current = null;
    };
  }, [lang, language, supportsDevice, device, server, followCursor, showHeard, showNucleus, showTick, showLevel]);

  const start = useCallback(() => { beginRef.current?.(); }, []);
  const pauseForGuide = useCallback((paused: boolean) => pauseInputRef.current?.(paused), []);
  const pause = useCallback(() => {
    endRef.current?.();
    syncStateNow();
  }, [syncStateNow]);

  const skip = useCallback((page: boolean) => {
    const from = alignerRef.current.cursor;
    if (from >= words.length) return;
    const skipped = page ? words.slice(from).filter(word => /[\p{L}\p{N}]/u.test(word)).length : 1;
    alignerRef.current.seek(page ? words.length : from + 1);
    if (device?.resetReading() || server?.resetReading()) alignerRef.current.beginRecognition();
    setListeningHint(null);
    issueRef.current = null; setIssue(null);
    showHeard([], true);
    applyAdvance(from, alignerRef.current.cursor - from, 0, skipped);
    syncStateNow();
  }, [words, device, server, applyAdvance, syncStateNow, showHeard]);

  const acceptPractice = useCallback((elapsedMs: number) => {
    const from = alignerRef.current.cursor;
    if (from >= words.length) return;
    accumulatedMsRef.current += Math.max(0, elapsedMs);
    alignerRef.current.seek(from + 1);
    showHeard([], true);
    applyAdvance(from, alignerRef.current.cursor - from, 1);
    syncStateNow();
  }, [words.length, applyAdvance, syncStateNow, showHeard]);

  const seek = useCallback(
    (index: number) => {
      clearTimeout(pageEndTimer.current);
      pageDoneRef.current = false;
      alignerRef.current.seek(index);
      if (device?.resetReading() || server?.resetReading()) alignerRef.current.beginRecognition();
      issueRef.current = null; setIssue(null);
      setListeningHint(null);
      // A focus left ahead of the old position would jump the new one forward on the next partial.
      focusRef.current.reset();
      for (const el of heardRef.current) el.classList.remove("word-heard");
      heardRef.current = [];
      const clamped = alignerRef.current.cursor;
      wordElsRef.current.forEach((_el, i) => {
        _el.classList.remove("word-error", "word-verified", "word-skipped");
        if (i !== clamped) paintWord(i, i < clamped ? "read" : "pending");
      });
      paintWord(clamped, "current");
      notifyCursor(clamped);
      syncStateNow();
    },
    [device, server, paintWord, syncStateNow, notifyCursor],
  );

  useEffect(() => {
    return () => {
      clearTimeout(pageEndTimer.current);
      if (followFrame.current !== undefined) cancelAnimationFrame(followFrame.current);
      if (glideFrame.current !== undefined) cancelAnimationFrame(glideFrame.current);
      glideRef.current?.watch?.disconnect();
    };
  }, []);

  return {
    device,
    currentIndex,
    wordsRead,
    wpm,
    elapsedMs,
    isListening,
    isSupported, isStarting, engine, deviceStage, deviceDownloadMB, speechError, listeningHint, issue, pauseForGuide, acceptPractice,
    subscribeCursor,
    getCursor,
    useDevice: device && engine === "browser" ? () => stalledNativeRef.current?.() : null,
    start,
    pause,
    skipWord: () => skip(false),
    skipPage: () => skip(true),
    seek,
    registerWordEl,
  };
}
