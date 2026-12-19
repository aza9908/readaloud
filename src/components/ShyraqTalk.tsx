import { PracticeLine } from "./PracticeLine";
import { useGuidePreferences } from "./GuidePreferences";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Hand, MessageCircle, Mic, Sparkles, Volume2 } from "lucide-react";
import type { GuideAudio, SubscribeVoiceLevel, VoiceOutcome } from "@/hooks/useGuideVoice";
import type { Language } from "@/lib/types";
import { transcribePhrase } from "@/lib/speechService";
import { LOCAL_DATA, localRequest } from "@/lib/localData";
import { ConversationFlame, conversationTones, flameTone } from "@/lib/flameResponse";
import { VoiceCapture } from "@/lib/voiceCapture";
import { CHAT_TIMEOUT_MS, LISTEN_LIMITS, reduceTalk, startSession, talkLines, talkQuestion, TRANSCRIBE_TIMEOUT_MS, type TalkEffect, type TalkEvent, type TalkSession, type TalkTurn } from "@/lib/talkSession";
import { failureCode, reportTalkTurn } from "@/lib/talkTelemetry";
import { reapplyAudioSession, useForRecording } from "@/lib/audioSession";
import { practiceLines, practicePool, type SpeechPart } from "@/lib/wordPractice";
import { ShyraqAvatar, type ShyraqMood } from "./ShyraqAvatar";
import { getBookserReply, readingRequest, retryCopy, type ChatResponse } from "@/lib/bookserConversation";
import { loadFacts, saveFacts, type ChildFact } from "@/lib/aboutMe";

/** The voice Shyraq speaks with: the page's guide voice, shared so he never talks over himself. */
export interface TalkVoice {
  activate: () => void;
  speak: (parts: GuideAudio[], options?: { introduction?: boolean; conversation?: boolean }) => Promise<VoiceOutcome>;
  prepare: (parts: GuideAudio[]) => Promise<void>;
  stop: () => void;
  subscribeVoiceLevel: SubscribeVoiceLevel;
}

/**
 * What the child is reading, so questions about the book are answered from the page.
 * `scene` only for a page that really has a picture; `words`: the book's tricky words, practised first.
 */
export interface TalkContext { title?: string; page?: string; word?: string; scene?: string; words?: string[] }

interface Props {
  language: Language;
  bookLanguage?: Language;
  voice: TalkVoice;
  /**
   * The microphone, created inside the tap that opened this screen (VoiceCapture.begin()), so the
   * talk starts with that one tap. Without it a "Talk" button creates it here.
   */
  capture?: VoiceCapture | null;
  context?: TalkContext;
  readingLight?: number;
  bookStress?: ReadonlyMap<string, number>;
  /** "Read the page to me" leaves the talk and reads the page, where there is one. */
  readPage?: () => void;
  /** The child's profile: what Shyraq remembers about them lives on this device under it (aboutMe.ts). */
  profileId?: string;
  close: () => void;
}

const tickleCopy = {
  ru: { action: "Пощекотать Bookser", hint: "Давай поболтаем! Коснись меня, и я засмеюсь.", reply: "Хи-хи! Перестань!" },
  kk: { action: "Bookser-ді қытықтау", hint: "Сөйлесейік! Мені түртсең, күлемін.", reply: "Хи-хи! Қойшы!" },
  en: { action: "Tickle Bookser", hint: "Let’s talk! Tap me to make me giggle.", reply: "Hee hee! Stop it!" },
};

const moods: Record<TalkSession["state"], ShyraqMood> = {
  idle: "hello", greeting: "hello", listening: "listen", thinking: "think", speaking: "cheerful", goodbye: "gentle", ended: "hello",
  retryGreeting: "gentle", retryAnswer: "gentle",
};

/**
 * Hands-free talk with Shyraq: one tap, then he greets, listens, thinks, answers and listens
 * again, with no buttons between turns. The turn-taking is the pure talkSession reducer; this
 * screen only runs its effects: the microphone (VoiceCapture, kept open for the whole talk so the
 * next turn starts without asking again), the speech server, the chat route and the guide voice.
 *
 * Latency is the point. The transcription starts the moment the child falls silent, the chat
 * request goes out as soon as the text is back, and the reply is spoken sentence by sentence:
 * the first sentence plays while the second is still being synthesised. The fixed lines
 * (greeting, goodbye, "I didn't catch that") are synthesised in the background so they come from
 * memory when needed.
 *
 * The microphone level and the karaoke light up through the DOM, never through React state.
 *
 * Every turn is observable: the screen always shows what Shyraq understood ("Я услышал: …"),
 * says so out loud when it was nothing, and names the failure when it was not the child: no
 * sound from the microphone, the speech server failing or timing out, or the chat route failing
 * (a retry keeps the actual question). Each turn's outcome and
 * timings go to anonymous telemetry (talkTelemetry.ts), never its audio or words.
 */
export function ShyraqTalk({ language, bookLanguage = language, voice, capture, context, bookStress, readPage, profileId, readingLight, close }: Props) {
  const { effects, spoken } = useGuidePreferences();
  const lines = talkLines[language];
  const practiceCopy = practiceLines[language];
  // Words for the game: the book's tricky words first, then starters in a fresh order each talk.
  const [seed] = useState(() => Math.floor(Math.random() * 1e9));
  const bookWords = (context?.words ?? []).join("\u0000");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pool = useMemo(() => practicePool(bookLanguage, context?.words ?? [], seed, 8, bookStress), [bookLanguage, bookWords, seed, bookStress]);
  const [session, setSession] = useState<TalkSession>(startSession);
  // What the child told Shyraq in earlier talks: on this device only, never on the server.
  const storage = typeof window === "undefined" ? undefined : (() => { try { return window.localStorage; } catch { return undefined; } })();
  const [remembered] = useState<ChildFact[]>(() => loadFacts(storage, profileId));
  const [notice, setNotice] = useState("");
  /** Timings of the turn in progress, for telemetry: listening, the speech itself, the transcript. */
  const timing = useRef<{ listenMs?: number; speechMs?: number; transcribeMs?: number }>({});
  /** The child's words are on their way to the speech server: "thinking" already, the microphone is quiet. */
  const [transcribing, setTranscribing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLParagraphElement>(null);
  const live = useRef<TalkSession>(session);
  const microphone = useRef<VoiceCapture | null>(null);
  const listening = useRef<AbortController>();
  const pending = useRef<AbortController>();
  const tapToTickle = useRef<() => void>(null);
  const [tickling, setTickling] = useState(false);
  const resumeTimer = useRef<number>();
  const speaking = useRef(0);
  const alive = useRef(true);
  /** When the child's last turn ended, to measure the wait until Shyraq's answer is heard. */
  const heardAt = useRef(0);
  const closeRef = useRef(close);
  closeRef.current = close;
  const readPageRef = useRef(readPage);
  readPageRef.current = readPage;

  // The child's voice level for Shyraq's listening nods (read on his animation frame, never React state).
  const [flame] = useState(() => new ConversationFlame());
  const childLevel = useRef(0);
  const setLevel = useCallback((level: number) => {
    childLevel.current = level;
    root.current?.style.setProperty("--voice-level", level.toFixed(2));
  }, []);

  // Karaoke in the bubble: the word being said lights up, said words settle. DOM only.
  const light = useCallback((index: number) => {
    const box = bubble.current;
    if (!box) return;
    box.querySelector(".word-narrated")?.classList.remove("word-narrated");
    box.querySelectorAll<HTMLElement>("[data-k]").forEach(span => span.classList.toggle("word-said", Number(span.dataset.k) < index));
    box.querySelector(`[data-k="${index}"]`)?.classList.add("word-narrated");
  }, []);

  const releaseMicrophone = useCallback(() => {
    listening.current?.abort();
    listening.current = undefined;
    microphone.current?.close();
    microphone.current = null;
    setLevel(0);
  }, [setLevel]);

  const runEffect = useRef<(effect: TalkEffect) => void>(() => {});
  const dispatch = useCallback((event: TalkEvent) => {
    if (!alive.current) return;
    const step = reduceTalk(live.current, event, { language, title: context?.title, pool, facts: remembered });
    if (step.session === live.current && !step.effects.length) return;
    if (step.session.state !== "thinking") pending.current?.abort();
    // Colour belongs to a single conversational turn. No feedback on reading errors.
    if (event.type === "heard" && step.session.state === "thinking") flame.respond(event.text);
    else if (event.type === "answered" && event.cue) flame.cue = event.cue;
    else if (step.session.state === "listening" || step.session.state === "goodbye" || step.session.practice) flame.respond("");
    live.current = step.session;
    setSession(step.session);
    for (const effect of step.effects) runEffect.current(effect);
  }, [language, context?.title, pool, remembered, flame]);

  // New facts from this talk are kept for the next one.
  useEffect(() => {
    if (session.facts && session.facts !== remembered) saveFacts(storage, profileId, session.facts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.facts, profileId]);

  runEffect.current = (effect: TalkEffect) => {
    window.clearTimeout(resumeTimer.current);
    setTickling(false);
    setTranscribing(false);
    switch (effect.kind) {
      case "speak": {
        listening.current?.abort();
        const id = ++speaking.current;
        const measure = heardAt.current;
        let offset = 0;
        // Preserve the single greeting and the word game's exact syllable and stress plan.
        const introduction = live.current.state === "greeting";
        const conversation = !effect.parts && live.current.state === "speaking";
        const mood = effect.mood ?? "gentle";
        const tones = conversation ? conversationTones(effect.sentences, flame.cue, mood) : [];
        const plan: SpeechPart[] = effect.parts ?? effect.sentences.map((text, i) => ({
          text, mood: introduction ? mood : tones[i] ?? flameTone(flame.cue, mood),
        }));
        const parts: GuideAudio[] = plan.map(({ text, voice: said, slow, syllables, mood }) => {
          const first = offset;
          offset += text.split(/\s+/u).filter(Boolean).length;
          return { language: slow || syllables?.length ? bookLanguage : language, text: said ?? text, ...(slow ? { slow } : {}), ...(syllables?.length ? { syllables } : {}),
            ...(mood && !slow && !syllables?.length ? { mood } : {}), follow: word => {
            if (speaking.current !== id) return;
            if (measure && first + word === 0 && root.current) {
              root.current.dataset.turnaround = String(Math.round(performance.now() - measure));
              heardAt.current = 0;
            }
            light(first + word);
          } };
        });
        void voice.speak(parts, { introduction, conversation }).then(outcome => {
          if (speaking.current === id) dispatch({ type: "spoken", played: outcome === "played" });
        });
        return;
      }
      case "listen": {
        voice.stop();
        speaking.current++;
        const stop = new AbortController();
        listening.current?.abort();
        listening.current = stop;
        void hear(stop);
        return;
      }
      case "ask":
        listening.current?.abort();
        listening.current = undefined;
        void answer(effect.question, effect.history, effect.turn, effect.facts);
        return;
      case "end":
        voice.stop();
        releaseMicrophone();
        // The goodbye has been said; leave the screen without another tap.
        window.setTimeout(() => { if (alive.current) closeRef.current(); }, effect.reason === "stopped" ? 0 : 400);
        return;
    }
  };

  // Keep the audio session open, but discard the empty turn before the first
  // audible sample. No clip, empty answer or timeout reaches speech recognition.
  function pauseForLaugh() {
    const mic = microphone.current;
    const stop = listening.current;
    if (!mic?.waitingQuietly || !stop || stop.signal.aborted || live.current.state !== "listening" || live.current.practice) return false;
    stop.abort();
    flame.quiet();
    setTickling(true);
    return (played: boolean) => {
      const current = () => alive.current && microphone.current === mic && listening.current === stop &&
        live.current.state === "listening" && !live.current.practice;
      if (!current()) return;
      const resume = () => { if (current()) runEffect.current({ kind: "listen" }); };
      // Let the last audio output buffer drain. A blocked hover can retry on tap immediately.
      if (played) resumeTimer.current = window.setTimeout(resume, 180);
      else resume();
    };
  }

  /** One listen: wait for speech, cut at the pause, transcribe at once. */
  async function hear(stop: AbortController) {
    const mic = microphone.current;
    if (!mic?.isOpen) { reportTalkTurn({ cause: "no-input", language }); dispatch({ type: "fault", cause: "no-input" }); return; }
    const listenStarted = performance.now();
    const turn = await mic.listen(LISTEN_LIMITS, stop.signal,
      (level, speaking) => setLevel(speaking ? Math.max(.2, level) : level),
      live.current.practice ? undefined : flame.listen);
    if (stop.signal.aborted || listening.current !== stop) return;
    flame.quiet();
    heardAt.current = performance.now();
    timing.current = { listenMs: heardAt.current - listenStarted, speechMs: turn.segment ? turn.segment.durationSec * 1000 : undefined };
    if (turn.noInput) {
      // The microphone delivered no sound at all: a fault the child should hear about, not "say it again".
      reportTalkTurn({ cause: "no-input", language, listenMs: timing.current.listenMs });
      dispatch({ type: "fault", cause: "no-input" });
      return;
    }
    if (!turn.segment) {
      reportTalkTurn({ cause: "empty", language, listenMs: timing.current.listenMs });
      dispatch({ type: "heard", text: "" });
      return;
    }
    setTranscribing(true);
    const sent = performance.now();
    const deadline = sent + TRANSCRIBE_TIMEOUT_MS;
    let text = "";
    let failure: { error: unknown; timedOut: boolean } | undefined;
    // One retry when the server is still busy with the previous clip (it cannot cancel a decode).
    for (let attempt = 0; attempt < 2; attempt++) {
      const timeout = new AbortController();
      const cancel = () => timeout.abort();
      stop.signal.addEventListener("abort", cancel, { once: true });
      const timer = window.setTimeout(cancel, Math.max(0, deadline - performance.now()));
      try { text = await transcribePhrase(live.current.practice ? bookLanguage : language, turn.segment, timeout.signal); failure = undefined; break; }
      catch (error) { failure = { error, timedOut: timeout.signal.aborted }; }
      finally { window.clearTimeout(timer); stop.signal.removeEventListener("abort", cancel); }
      if (stop.signal.aborted) return;
      if (failureCode(failure.error, failure.timedOut) !== "busy" || deadline - performance.now() < 2000) break;
      await new Promise(resolve => window.setTimeout(resolve, 600));
      if (stop.signal.aborted || listening.current !== stop || !alive.current) return;
    }
    if (stop.signal.aborted || listening.current !== stop || !alive.current) return;
    setTranscribing(false);
    timing.current.transcribeMs = performance.now() - sent;
    listening.current = undefined;
    if (failure) {
      reportTalkTurn({ cause: failure.timedOut ? "transcribe-timeout" : "transcribe-failed", language, ...timing.current,
        code: failureCode(failure.error, failure.timedOut) });
      dispatch({ type: "unheard" });
      return;
    }
    setNotice("");
    if (!talkQuestion(text)) {
      reportTalkTurn({ cause: "empty", language, ...timing.current });
      dispatch({ type: "heard", text: "" });
      return;
    }
    if (readPageRef.current && readingRequest(language, text) === "page") {
      // Leaving to read the page is the answer.
      reportTalkTurn({ cause: "ok", language, ...timing.current });
      dispatch({ type: "stop" });
      readPageRef.current();
      return;
    }
    dispatch({ type: "heard", text });
    // A word-game turn (or the request that starts one) never reaches the chat: it is a whole turn here.
    if (live.current.state !== "thinking") reportTalkTurn({ cause: "ok", language, ...timing.current });
  }

  /** Use the same conversation endpoint for speech and text. Cancel a turn
   * when leaving the conversation or starting practice. */
  async function answer(question: string, history: TalkTurn[], turn: number, facts: ChildFact[]) {
    setNotice("");
    const scene = context?.scene?.trim() || undefined;
    const body = { language, question, title: context?.title, page: context?.page, word: context?.word, scene, history, facts };
    const report = { language, ...timing.current, historyTurns: history.length, hasPage: !!context?.page };
    const asked = performance.now();
    pending.current?.abort();
    const request = pending.current = new AbortController();
    const timer = window.setTimeout(() => request.abort(), CHAT_TIMEOUT_MS);
    try {
      const reply = await getBookserReply(body, () => LOCAL_DATA
        ? localRequest<ChatResponse>("shyraq/chat", body, request.signal)
        : Promise.reject({ code: "no-server" }));
      if (!alive.current || pending.current !== request || live.current.turn !== turn || live.current.state !== "thinking") return;
      reportTalkTurn({ ...report, cause: "ok", chatMs: performance.now() - asked,
        turnaroundMs: heardAt.current ? performance.now() - heardAt.current : undefined });
      dispatch({ type: "answered", ...reply, turn });
    } catch (error) {
      if (!alive.current || pending.current !== request || live.current.turn !== turn || live.current.state !== "thinking") return;
      const timedOut = request.signal.aborted;
      const code = failureCode(error, timedOut);
      reportTalkTurn({ ...report, cause: timedOut ? "chat-timeout" : "chat-failed", chatMs: performance.now() - asked, code });
      dispatch({ type: "chatFailed", turn, limited: code === "chat-limit" });
    } finally {
      window.clearTimeout(timer);
      if (pending.current === request) pending.current = undefined;
    }
  }

  /** Open the microphone (asked once, kept open for the whole talk) and start the loop. */
  async function begin(mic: VoiceCapture) {
    microphone.current = mic;
    voice.activate();
    try { await mic.open(); await mic.waitForInput(); }
    catch {
      // Refused or absent: Shyraq says so once and the screen closes (VoiceCaptureError).
      if (!alive.current || microphone.current !== mic) return;
      microphone.current = null;
      reportTalkTurn({ cause: "denied", language });
      dispatch({ type: "fault", cause: "denied" });
      return;
    }
    if (!alive.current || microphone.current !== mic || !mic.isOpen) { mic.close(); return; }
    dispatch({ type: "start" });
    // The fixed lines, synthesised while Shyraq greets, so they play from memory later.
    // Same moods as talkSession gives them, so the prepared audio is the one played.
    void voice.prepare(([[lines.unheard, "gentle"], [lines.transcribeFailed, "gentle"], [lines.goodbye, "gentle"], [lines.goodbyeSilent, "gentle"]] as const)
      .map(([text, mood]) => ({ language, text, mood })));
  }

  useLayoutEffect(() => {
    alive.current = true;
    // iPhone: play-and-record for the whole talk, from the first tap to the goodbye, so Shyraq's
    // voice and the microphone never fight over the session between turns.
    useForRecording(true, "talk");
    if (capture && !microphone.current) void begin(capture);
    const leave = () => dispatch({ type: "stop" });
    const onVisibility = () => { if (document.hidden) leave(); else reapplyAudioSession(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leave);
    return () => {
      alive.current = false;
      pending.current?.abort();
      window.clearTimeout(resumeTimer.current);
      useForRecording(false, "talk");
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leave);
      speaking.current++;
      voice.stop();
      // React StrictMode immediately reattaches the same capture. Never open it
      // twice or close it before permission returns. Stop/pagehide close synchronously.
      queueMicrotask(() => { if (!alive.current) releaseMicrophone(); });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The exit button keeps the keyboard focus on open and Escape leaves, as every sheet does.
  const exit = useRef<HTMLButtonElement>(null);
  useEffect(() => { exit.current?.focus({ preventScroll: true }); }, []);

  const state = session.state === "listening" && transcribing ? "thinking" : session.state;
  const retryAudio = state === "retryGreeting" || state === "retryAnswer";
  const playful = state === "listening" && !session.practice && effects && spoken;
  const showLaugh = playful && tickling;
  const repeatGreeting = state === "listening" && !showLaugh && !session.practice &&
    !session.turn && !session.silences && session.heard === undefined && session.history.length === 1;
  const status = showLaugh ? lines.speaking : state === "listening" ? lines.listening : state === "thinking" ? lines.thinking
    : state === "greeting" || state === "speaking" || state === "goodbye" ? lines.speaking : "";
  const prompt = playful && session.heard === undefined ? tickleCopy[language].hint
    : state === "listening" ? lines.listening + "…" : state === "thinking" ? lines.thinking + "…" : lines.title;
  const words = session.saying.join(" ").split(/\s+/u).filter(Boolean);
  const onShyraq = () => {
    if (playful) { tapToTickle.current?.(); return; }
    if (state === "idle" && !microphone.current) {
      const mic = VoiceCapture.begin();
      if (!mic) { setNotice(lines.noMicrophone); return; }
      void begin(mic);
      return;
    }
    dispatch({ type: "tap" });
  };

  const practice = session.practice;
  const current = practice?.words[practice.index];
  const canPractise = !practice && pool.length > 0 && ["greeting", "listening", "thinking", "speaking"].includes(session.state);

  return <div ref={root} className="shyraq-talk" role="dialog" aria-modal="true" aria-label={lines.title} lang={language}
    data-state={state} data-mode={practice ? "practice" : "chat"} onKeyDown={event => { if (event.key === "Escape") dispatch({ type: "stop" }); }}>
    <h1 className="sr-only">{lines.title}</h1>
    <div className="shyraq-talk-stage">
      <button type="button" className="shyraq-talk-art" aria-label={showLaugh ? lines.tapHint : playful ? tickleCopy[language].action : state === "idle" || retryAudio ? lines.start : lines.tapHint} onClick={onShyraq}>
        <ShyraqAvatar readingLight={readingLight} tickleSound={(playful || (effects && spoken && state === "idle" && !microphone.current)) && language}
          listeningTickle={playful ? { tap: tapToTickle, pause: pauseForLaugh } : undefined}
          subscribeVoiceLevel={voice.subscribeVoiceLevel} playing={state === "greeting" || state === "speaking" || state === "goodbye"} mood={state === "speaking" && !practice ? session.delivery ?? "gentle" : moods[state]} listeningLevel={childLevel} conversation={practice ? undefined : flame} />
      </button>
      {status && <p className="shyraq-talk-status" role="status" data-state={showLaugh ? "speaking" : state}>
        {!showLaugh && state === "listening" ? <Mic size={20} aria-hidden="true" /> : state === "thinking" ? <span className="shyraq-talk-dots" aria-hidden="true"><i /><i /><i /></span> : <Hand size={20} aria-hidden="true" />}
        {status}
      </p>}
    </div>
    <div className="shyraq-talk-words">
    {practice && current && <div className="shyraq-practice-card" data-tries={practice.tries}>
      <p className="shyraq-practice-progress">{practiceCopy.progress(practice.index + 1, practice.words.length)}</p>
      <p className="shyraq-practice-word" lang={bookLanguage} aria-label={current.word}>
        <PracticeLine word={current.word}>
          {current.parts.map((part, index) => <span key={index} data-stressed={index === current.stressed ? "" : undefined}>{part}</span>)}
        </PracticeLine>
      </p>
      <ol className="shyraq-practice-dots" aria-hidden="true">
        {practice.words.map((word, index) => <li key={word.word} data-result={practice.results[index] ?? (index === practice.index ? "current" : "next")} />)}
      </ol>
    </div>}
    <div className="guide-bubble shyraq-talk-bubble">
      {words.length
        ? <p ref={bubble} key={state + ":" + session.turn + ":" + session.saying.join("|")} className="guide-karaoke" aria-live="polite">
          {words.map((word, index) => <span key={index} data-k={index}>{word} </span>)}
        </p>
        : <p role="status">{showLaugh ? tickleCopy[language].reply : notice || prompt}</p>}
    </div>
    {!showLaugh && session.heard !== undefined && <p className="shyraq-talk-heard" data-heard={session.heard ? "words" : "nothing"}>
      {session.heard ? lines.heardCaption(session.heard) : lines.heardNothing}</p>}
    {session.trouble && <p className="shyraq-talk-trouble" role="status" data-trouble={session.trouble}>{session.trouble === "chat" && !session.retryQuestion
      ? retryCopy[language].later : lines.troubleCopy[session.trouble]}</p>}
    {session.trouble === "chat" && session.retryQuestion && state === "listening" && !showLaugh &&
      <button type="button" className="world-secondary" onClick={() => {
        if (microphone.current?.waitingQuietly && session.retryQuestion) dispatch({ type: "heard", text: session.retryQuestion });
      }}>{retryCopy[language].retry}</button>}
    {(state === "greeting" || state === "speaking") && <p className="shyraq-talk-hint">{lines.tapHint}</p>}
    </div>
    <div className="shyraq-talk-actions">
      {(retryAudio || repeatGreeting) && <button type="button" className={retryAudio ? "shyraq-talk-practice" : "world-secondary shyraq-talk-chat"} onClick={() => {
        if (repeatGreeting && !microphone.current?.waitingQuietly) return;
        voice.activate();
        dispatch({ type: "replay" });
      }}><Volume2 size={24} aria-hidden="true" />{lines.replay}</button>}
      {canPractise && <button type="button" className="shyraq-talk-practice" onClick={() => dispatch({ type: "practise" })}>
        <Sparkles size={24} aria-hidden="true" />{practiceCopy.button}</button>}
      {practice && session.state !== "goodbye" && <button type="button" className="world-secondary shyraq-talk-chat" onClick={() => dispatch({ type: "chat" })}>
        <MessageCircle size={20} aria-hidden="true" />{practiceCopy.chat}</button>}
      <button ref={exit} type="button" className="world-secondary shyraq-talk-exit" onClick={() => dispatch({ type: "stop" })}>{lines.stop}</button>
    </div>
  </div>;
}
