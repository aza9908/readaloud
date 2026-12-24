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
 *   does NOT read the throttled React state — it subscribes to the visible focus
 *   independently of the verified cursor used for rewards.
 */

import { FocusGlide } from "./focusGlide";
import { paintWordMark, ReadingMistakes, savedWordMarks, type WordDecision } from "./wordMarks";
import { revealWord } from "@/lib/readerViewport";
import { isProfane } from "../../server/profanity.mjs";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cachedReadingHints, hasBundledSpeech, DeviceSpeech, deviceSpeechAvailable, speechLanguage } from "@/lib/deviceSpeech";
import { canRecordWave } from "@/lib/recordWave";
import { EXPECTED_WORDS } from "@/lib/expectedWords";
import { ServerReading } from "@/lib/serverReading";
import { LOCAL_DATA } from "@/lib/localData";
import { fallsBackFromServer, prefersServerReading, serverDownKey } from "@/lib/readingEngine";
import { SpeechResults, localRecognitionConstructor, type LocalSpeechRecognition } from "@/lib/speechResults";
import { wordsPerMinute } from "@/lib/alignment";
import { ReadingMotion } from "@/lib/readingMotion";
import { ReadingFocus, type HeardTiming } from "@/lib/readingFocus";
import { PredictiveFocus } from "@/lib/predictiveFocus";
import type { Nucleus } from "@/lib/syllableTracker";

import type { ReadingAttempt } from "@/lib/readingAttempt";
import { VerifiedReadingCursor, MIN_WORD_CONFIDENCE, UNKNOWN_WORD } from "@/lib/verifiedReading";

export interface SpeechReaderOptions {
  words: string[];
  markPage: string;
  lang: string;
  serverEnabled: boolean;
  /** A group reading on shared Wi-Fi only needs verified transcription. */
  liveHints?: boolean;
  fastHighlight?: boolean;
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
  oralConfirmed: number;
  oralTotal: number;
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
  /** Connectivity notices must remain visible while the guide asks for a word retry. */
  connectionHint: string | null;
  issue: ReadingIssue | null;
  pauseForGuide: (paused: boolean) => void;
  deviceDownloadMB: number;
  acceptPractice: (elapsedMs: number) => void;
  /** The word highlighted on the page, including predictions. Never used for credit. */
  subscribeFocus: (fn: (index: number) => void) => () => void;
  /** Verified position for rewards, bookmarks and practice. */
  subscribeCursor: (fn: (index: number) => void) => () => void;
  getCursor: () => number;
  mayPlayHint: () => boolean;
  start: () => void;
  pause: () => void;
  useDevice: (() => void) | null;
  retryWord: () => void;
  skipWord: () => void;
  skipPage: () => void;
  seek: (index: number, verified?: readonly number[]) => void;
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
  const liveHints = opts.liveHints !== false;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [wordsRead, setWordsRead] = useState(0);
  const [wpm, setWpm] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [listeningHint, setListeningHint] = useState<string | null>(null);
  const [connectionHint, setConnectionHint] = useState<string | null>(null);
  const [issue, setIssue] = useState<ReadingIssue | null>(null);
  const issueRef = useRef<ReadingIssue | null>(null);
  const pauseInputRef = useRef<((paused: boolean) => void) | null>(null);
  const guideSpeakingRef = useRef(false);
  const verifiedRef = useRef(onWordsVerified);
  verifiedRef.current = onWordsVerified;
  const [speechError, setSpeechError] = useState<string | null>(null);
  const language = speechLanguage(lang);
  const bundled = hasBundledSpeech && liveHints;
  const supportsDevice = (language !== "kk" || bundled) && deviceSpeechAvailable();
  const device = useMemo(() => supportsDevice ? new DeviceSpeech(language) : null, [supportsDevice, language]);
  const server = useMemo(() => serverEnabled && canRecordWave() ? new ServerReading(language) : null, [serverEnabled, language]);
  const isSupported = !!server || supportsDevice || (language !== "kk" && !!localRecognitionConstructor());
  const warmBook = bundled && words.length > 0;
  useEffect(() => {
    if (warmBook) device?.warmLanguage();
  }, [device, warmBook]);
  const [engine, setEngine] = useState<SpeechReaderApi["engine"]>("browser");
  const [deviceDownloadMB, setDeviceDownloadMB] = useState(0);
  const [deviceStage, setDeviceStage] = useState<"model" | "microphone" | null>(null);

  const alignerRef = useRef<VerifiedReadingCursor>(new VerifiedReadingCursor());
  // Read the preference on capture start. Changing it while paused must not reset page progress.
  const fastHighlight = useRef(false);
  fastHighlight.current = !!opts.fastHighlight;
  const focusRef = useRef<ReadingFocus>(new ReadingFocus(alignerRef.current));
  const wordsReadRef = useRef(0);
  // Only voice-driven advances. Page turns, manual skips, provisional words
  // and the separate pronunciation exercise do not enter oral accuracy.
  const oral = useRef({ oralConfirmed: 0, oralTotal: 0 });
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
  const decisions = useRef(new Map<number, WordDecision>());
  const mistakes = useRef(new ReadingMistakes());
  const currentElRef = useRef<HTMLElement | null>(null);
  const pageEndTimer = useRef<number>();
  const followFrame = useRef<number>();
  const followCursor = useCallback(() => {
    if (followFrame.current !== undefined) cancelAnimationFrame(followFrame.current);
    followFrame.current = requestAnimationFrame(() => {
      if (!listeningRef.current) return;
      const current = currentElRef.current;
      if (!current || !current.isConnected) return;
      revealWord(current, true);
    });
  }, []);
  const pageDoneRef = useRef(false);
  const onPageCompleteRef = useRef(onPageComplete);
  const onProgressRef = useRef(onProgress);
  onPageCompleteRef.current = onPageComplete;
  onProgressRef.current = onProgress;

  // ── Verified cursor notifications ──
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
  const mayPlayHint = useCallback(() => !!listeningRef.current && wantListeningRef.current &&
    !guideSpeakingRef.current && (engine !== "server" || !!server?.canPrompt), [engine, server]);
  const getCursor = useCallback(() => alignerRef.current.cursor, []);

  // ── Microphone meter: shows the child (and the parent) that the voice is reaching the reader.
  // Written straight to a CSS variable once per frame, never through React state.
  const levelFrame = useRef<number>();
  const levelValue = useRef(0);
  const levelMeter = useRef<HTMLElement | null>(null);
  const showLevel = useCallback((level: number) => {
    levelValue.current = Math.max(level, levelValue.current * 0.85);
    if (levelFrame.current !== undefined) return;
    levelFrame.current = requestAnimationFrame(() => {
      levelFrame.current = undefined;
      if (!levelMeter.current?.isConnected) levelMeter.current = document.querySelector<HTMLElement>(".reader-mic-level");
      const style = levelMeter.current?.style;
      const value = levelValue.current.toFixed(2);
      if (style && style.getPropertyValue("--mic") !== value) style.setProperty("--mic", value);
    });
  }, []);

  // ── Instant feedback, as in Google Read Along: a word the recogniser has just heard lights up
  // at once from the partial result. Credit and coins still come only from verified words.
  // The last word stays current until the verified cursor completes the page.
  const shownFocusRef = useRef(0);
  const motion = useRef(new ReadingMotion(focusRef.current.auditor));
  const motionFrame = useRef<number>();
  const resetMotion = useCallback((index: number) => {
    if (motionFrame.current !== undefined) cancelAnimationFrame(motionFrame.current);
    motionFrame.current = undefined;
    motion.current.reset(index, words);
  }, [words]);
  // Keep the cue on the same word as the page, even while the verified cursor
  // catches up. The prediction may point past the last word, the cue cannot.
  const focusSubsRef = useRef(new Set<(index: number) => void>());
  const promptIndexRef = useRef(0);
  const subscribeFocus = useCallback((fn: (index: number) => void) => {
    focusSubsRef.current.add(fn);
    fn(promptIndexRef.current);
    return () => { focusSubsRef.current.delete(fn); };
  }, []);
  const notifyFocus = useCallback(() => {
    const { length } = alignerRef.current;
    const index = shownFocusRef.current >= length ? motion.current.lastWord : shownFocusRef.current;
    if (index === promptIndexRef.current) return;
    promptIndexRef.current = index;
    focusSubsRef.current.forEach(fn => fn(index));
  }, []);
  const paintFocus = useCallback((index: number) => {
    const aligner = alignerRef.current;
    const visible = Math.min(index, aligner.length);
    const previous = shownFocusRef.current;
    shownFocusRef.current = visible;
    // A normal step only repaints the word we left and the new one. A
    // deliberate retry also clears any tentative trail after the retry.
    const last = Math.max(previous, visible);
    for (let i = Math.min(previous, visible); i <= last; i++) paintWord(i, visible > previous);
    // The marker and the prompt move together. Credit still waits for verification.
    if (visible < aligner.length) {
      followCursor();
    } else if (aligner.length && aligner.cursor === aligner.length) {
      if (!pageDoneRef.current) {
        pageDoneRef.current = true;
        pageEndTimer.current = window.setTimeout(() => {
          syncRef.current();
          onPageCompleteRef.current();
        }, 0);
      }
    }
    notifyFocus();
  }, [notifyFocus, followCursor]);
  // Only the marker and the cue are paced. Credits, retries, timed words
  // and the ASR window still move immediately on the verified transcript.
  const advanceMotion = useCallback(function draw() {
    motionFrame.current = undefined;
    const position = motion.current.step(performance.now(), focusRef.current.stepInterval(motion.current.index));
    if (position !== shownFocusRef.current) paintFocus(position);
    if (motion.current.pending) motionFrame.current = requestAnimationFrame(draw);
  }, [paintFocus]);
  const aimFocus = useCallback((candidate: number) => {
    const { cursor, length } = alignerRef.current;
    motion.current.aim(candidate, cursor, length);
    if (motion.current.pending && motionFrame.current === undefined) advanceMotion();
  }, [advanceMotion]);
  const showHeard = useCallback((spoken: string[], settle = false, timing?: HeardTiming) => {
    focusRef.current.heard(spoken, settle, timing);
    aimFocus(focusRef.current.motionTarget);
  }, [aimFocus]);
  const showNucleus = useCallback((nucleus: Nucleus) => {
    focusRef.current.nucleus(nucleus);
    aimFocus(focusRef.current.motionTarget);
  }, [aimFocus]);
  const showTick = useCallback((time: number) => {
    focusRef.current.tick(time);
    aimFocus(focusRef.current.motionTarget);
  }, [aimFocus]);

  // ── Page load: the aligner drops speech from the previous page ──
  useLayoutEffect(() => {
    decisions.current.clear();
    mistakes.current.open(opts.markPage, words);
    alignerRef.current.setPage(words, 0, language);
    focusRef.current.setPage(words, language);
    resetMotion(alignerRef.current.cursor);
    shownFocusRef.current = alignerRef.current.cursor;
    if (device?.resetReading() || server?.resetReading()) alignerRef.current.beginRecognition();
    setListeningHint(null);
    issueRef.current = null;
    setIssue(null);
    pageDoneRef.current = false;
    clearTimeout(pageEndTimer.current);
    currentElRef.current = null;
    for (const index of wordElsRef.current.keys()) paintWord(index);
    setCurrentIndex(alignerRef.current.cursor);
    notifyFocus();
    notifyCursor(alignerRef.current.cursor);
  }, [words, language, device, server, notifyCursor, notifyFocus, resetMotion, opts.markPage]);

  const glide = useRef<FocusGlide>();
  // Initial refs and layout changes may wait until layout settles. Speech
  // steps use the current display frame, including steps already inside rAF.
  // ── DOM highlighting, with a strict single-cursor invariant ──
  const paintWord = useCallback((index: number, forward = false) => {
    const el = wordElsRef.current.get(index);
    if (!el) return;
    const visible = shownFocusRef.current;
    el.classList.toggle("word-error", issueRef.current?.index === index);
    paintWordMark(el, index, visible, alignerRef.current.cursor, decisions.current.get(index), mistakes.current.has(index));
    if (index === visible) {
      if (currentElRef.current !== el) {
        currentElRef.current = el;
        if (FOCUS_GLIDE) {
          glide.current ??= new FocusGlide();
          glide.current.show(el, forward && listeningRef.current, motion.current.pending);
        }
      }
    } else if (currentElRef.current === el) currentElRef.current = null;
  }, []);

  const registerWordEl = useCallback((index: number, el: HTMLElement | null) => {
    if (el) {
      wordElsRef.current.set(index, el);
      // Refs are reattached on font-size, syllable and keyboard-focus changes.
      paintWord(index);
    } else {
      if (currentElRef.current === wordElsRef.current.get(index)) currentElRef.current = null;
      wordElsRef.current.delete(index);
    }
  }, [paintWord]);

  const computeElapsed = () =>
    accumulatedMsRef.current + (startedAtRef.current !== null ? Date.now() - startedAtRef.current : 0);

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
      ...oral.current,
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
      // Mark the verified phrase now, preserving the single visible word as the marker catches up.
      const verified: number[] = [];
      // Words the engine skipped to follow the child: shown as skipped, never credited.
      const passed = Array.isArray(skipped) ? new Set(skipped) : undefined;
      for (let i = from; i < to; i++) {
        if (passed?.has(i)) {
          if (decisions.current.get(i) !== "saved") decisions.current.set(i, "skipped");
        } else if (verified.length < matched && /[\p{L}\p{N}]/u.test(words[i] ?? "")) {
          mistakes.current.correct(i);
          decisions.current.set(i, "verified");
          verified.push(i);
        } else if (!passed && (skipped as number) > 0 && /[\p{L}\p{N}]/u.test(words[i] ?? "")) {
          if (decisions.current.get(i) !== "saved") decisions.current.set(i, "skipped");
        }
        // A late verification may not move the marker. Promote its
        // tentative mark now, even if no more speech or frames follow.
        paintWord(i);
      }
      if (verified.length) wordsReadRef.current += verifiedRef.current(verified);
      skippedRef.current += Array.isArray(skipped) ? skipped.length : skipped;
      notifyCursor(to);
      aimFocus(to);
    },
    [words, paintWord, notifyCursor, aimFocus],
  );

  /** A word passed over after two misses was then heard exactly: shown and credited as read. */
  function creditLate(indices: number[]) {
    for (const index of indices) {
      mistakes.current.correct(index);
      decisions.current.set(index, "verified");
      paintWord(index);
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
    (text: string, final: boolean, streaming = false, stablePartial = false, attempt?: ReadingAttempt) => {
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
      const result = cursor.confirm(text, final, stablePartial, attempt);
      const { advanced, matched, struggled, mismatch, accepted, skipped, recovered } = result;
      mistakes.current.observe(before, cursor.cursor, text, final, result);
      rememberStruggles([...struggled, ...skipped]);
      oral.current.oralTotal += matched + skipped.length;
      oral.current.oralConfirmed = Math.min(oral.current.oralTotal, oral.current.oralConfirmed + matched + recovered.length);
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
    let reconnect: number | undefined;
    let results = new SpeechResults();
    let fellBackFromServer = false;
    let serverGone = false;
    let offline = false;
    setEngine(mode);
    setDeviceStage(null);
    setSpeechError(null);
    setConnectionHint(null);

    // ServerReading drops microphone samples while offline. A slow response
    // still counts as reading. Repeated success notices must never restart
    // the running clock.
    function syncClock() {
      if (offline || guideSpeakingRef.current || !listeningRef.current) stopClock();
      else startedAtRef.current ??= Date.now();
    }
    function stopCapture() {
      offline = false;
      window.clearTimeout(reconnect);
      setConnectionHint(null);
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
      showHeard([], true);
      listeningRef.current = true;
      syncClock();
      setDeviceStage(null);
      setIsStarting(false);
      setIsListening(true);
      followCursor();
    }
    function startServer() {
      if (!server) return;
      offline = false;
      window.clearTimeout(reconnect);
      setConnectionHint(null);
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
      focusRef.current.predict.setTiming(!PredictiveFocus.tuning.enabled ? "off" : fastHighlight.current ? "fast" : "steady");
      focusRef.current.restart();
      aimFocus(alignerRef.current.cursor);
      // Microphone check: if no voice reaches us, say so instead of silently waiting.
      let voiceHeard = false;
      watchdog = window.setTimeout(() => {
        if (active && wantListeningRef.current && !voiceHeard) setListeningHint("Пока не слышно голоса. Проверь, что микрофон подключён и выбран, и говори чуть громче.");
      }, 6500);
      void server.start({
        ready,
        connection: state => {
          if (!active || !wantListeningRef.current) return;
          if (offline !== (state === "offline")) {
            offline = state === "offline";
            syncClock();
          }
          setConnectionHint(state === "offline" ? "Связь пропала. Подожди, пока интернет вернётся." :
            state === "slow" ? "Связь медленная. Проверяю прочитанные слова." : null);
        },
        voice: () => { voiceHeard = true; setListeningHint(null); },
        tentative: (words, settle, timing) => { if (wantListeningRef.current && listeningRef.current) showHeard(words, settle, timing); },
        frame: (db, zcr, share, time) => {
          if (wantListeningRef.current && listeningRef.current && !guideSpeakingRef.current) {
            focusRef.current.frame(db, zcr, share, time);
          }
        },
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
        // iOS may not expose the connection type at all. Start on-device
        // evidence from the first sample, independently of upload speed.
        preferLocalHints: !!device && bundled,
        localHints: !liveHints ? undefined : device && bundled
          ? (_, rate, hint, unavailable) => device.bundledHints(rate, hint, unavailable)
          : cachedReadingHints,
        resetHint: () => focusRef.current.resetStream(),
        hint: !liveHints ? undefined : (text, final, time) => {
          if (!active || !wantListeningRef.current || !listeningRef.current || guideSpeakingRef.current) return;
          focusRef.current.streamHint(text, final, time);
          aimFocus(focusRef.current.motionTarget);
        },
        stalled: () => focusRef.current.auditor.needsRecovery,
        retrying: () => alignerRef.current.awaitingRetry,
        transcript: (text, final, stablePartial, attempt) => {
          if (wantListeningRef.current && listeningRef.current) return transcriptRef.current(text, final, true, stablePartial, attempt);
        },
        failed: (message, canFallback) => {
          if (!active || !wantListeningRef.current) return;
          // Keep the existing verifier recovery policy independent of local hints.
          if (canFallback && !fellBackFromServer) {
            fellBackFromServer = true;
            server.stop();
            reconnect = window.setTimeout(() => { if (active && wantListeningRef.current) startServer(); }, 800);
          } else if (canFallback && fallsBackFromServer(language) && (rec || device)) leaveServer(message);
          else fail(message);
        },
      });
      if (guideSpeakingRef.current) server.pauseInput(true);
    }
    /** The server is unreachable twice in a row: go on with the browser or device recogniser (English). */
    function leaveServer(message: string) {
      try { sessionStorage.setItem(serverDownKey(language), "1"); } catch { /* Session-only preference. */ }
      focusRef.current.predict.setTiming("off");
      serverGone = true;
      server?.stop();
      offline = false;
      setConnectionHint(null);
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
      focusRef.current.predict.setTiming("off");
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
        reading: (text, final) => deliver(text, final, !final),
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
      // Discard the old forecast. Do not drag the marker backwards during a hint.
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
      else syncClock();
    };
    endRef.current = stopCapture;
    return () => {
      active = false;
      window.clearTimeout(reconnect);
      window.clearTimeout(watchdog);
      window.clearTimeout(timer);
      wantListeningRef.current = false; listeningRef.current = false; stopClock();
      if (rec) {
        rec.onspeechstart = rec.onstart = rec.onresult = rec.onend = rec.onerror = null;
        try { rec.stop(); } catch { /* Already stopped. */ }
      }
      server?.stop();
      device?.dispose();
      guideSpeakingRef.current = false;
      pauseInputRef.current = null;
      stalledNativeRef.current = endRef.current = beginRef.current = null;
    };
  }, [lang, language, supportsDevice, device, server, bundled, liveHints, followCursor, aimFocus, showHeard, showNucleus, showTick, showLevel]);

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
    if (page) {
      resetMotion(alignerRef.current.cursor);
      paintFocus(alignerRef.current.cursor);
    }
    syncStateNow();
  }, [words, device, server, applyAdvance, syncStateNow, showHeard, resetMotion, paintFocus]);

  const acceptPractice = useCallback((elapsedMs: number) => {
    const from = alignerRef.current.cursor;
    if (from >= words.length) return;
    accumulatedMsRef.current += Math.max(0, elapsedMs);
    alignerRef.current.seek(from + 1);
    showHeard([], true);
    applyAdvance(from, alignerRef.current.cursor - from, 1);
    syncStateNow();
  }, [words.length, applyAdvance, syncStateNow, showHeard]);

  // The guide's retry button starts a new recording of the same word.
  // Seeking would erase the first miss and the earlier verification marks.
  const retryWord = useCallback(() => {
    const cursor = alignerRef.current;
    const index = cursor.cursor;
    if (issueRef.current?.index !== index || cursor.isPageComplete) return;
    if (device?.resetReading() || server?.resetReading()) cursor.beginRecognition();
    else cursor.dropPendingSpeech();
    issueRef.current = null;
    setIssue(null);
    setListeningHint(null);
    wordElsRef.current.get(index)?.classList.remove("word-error");
    focusRef.current.reset();
    resetMotion(index);
    paintFocus(index);
  }, [device, server, resetMotion, paintFocus]);

  const seek = useCallback(
    (index: number, verified?: readonly number[]) => {
      clearTimeout(pageEndTimer.current);
      pageDoneRef.current = false;
      alignerRef.current.seek(index);
      if (device?.resetReading() || server?.resetReading()) alignerRef.current.beginRecognition();
      issueRef.current = null; setIssue(null);
      setListeningHint(null);
      // A focus left ahead of the old position would jump the new one forward on the next partial.
      focusRef.current.reset();
      const clamped = alignerRef.current.cursor;
      decisions.current = savedWordMarks(verified, alignerRef.current.length);
      mistakes.current.resetAttempt();
      resetMotion(clamped);
      shownFocusRef.current = clamped;
      for (const i of wordElsRef.current.keys()) paintWord(i);
      followCursor();
      notifyFocus();
      notifyCursor(clamped);
      syncStateNow();
    },
    [device, server, paintWord, syncStateNow, notifyCursor, notifyFocus, resetMotion, followCursor],
  );

  useEffect(() => {
    return () => {
      clearTimeout(pageEndTimer.current);
      if (motionFrame.current !== undefined) cancelAnimationFrame(motionFrame.current);
      if (followFrame.current !== undefined) cancelAnimationFrame(followFrame.current);
      glide.current?.dispose();
    };
  }, []);

  return {
    device,
    currentIndex,
    wordsRead,
    wpm,
    elapsedMs,
    isListening,
    isSupported, isStarting, engine, mayPlayHint, deviceStage, deviceDownloadMB, speechError,
    listeningHint: connectionHint ?? listeningHint, connectionHint, issue, pauseForGuide, acceptPractice,
    subscribeFocus,
    subscribeCursor,
    getCursor,
    useDevice: device && engine === "browser" ? () => stalledNativeRef.current?.() : null,
    start,
    pause,
    retryWord,
    skipWord: () => skip(false),
    skipPage: () => skip(true),
    seek,
    registerWordEl,
  };
}
