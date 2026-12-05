import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Hand, Mic } from "lucide-react";
import type { GuideAudio, SubscribeVoiceLevel, VoiceOutcome } from "@/hooks/useGuideVoice";
import type { Language } from "@/lib/types";
import { transcribePhrase } from "@/lib/speechService";
import { LOCAL_DATA, localRequest } from "@/lib/localData";
import { VoiceCapture } from "@/lib/voiceCapture";
import { CHAT_TIMEOUT_MS, LISTEN_LIMITS, reduceTalk, startSession, talkLines, talkQuestion, TRANSCRIBE_TIMEOUT_MS, type TalkEffect, type TalkEvent, type TalkSession, type TalkTurn } from "@/lib/talkSession";
import { failureCode, reportTalkTurn } from "@/lib/talkTelemetry";
import { reapplyAudioSession, useForRecording } from "@/lib/audioSession";
import { ShyraqAvatar, type ShyraqMood } from "./ShyraqAvatar";
import { scriptedReply } from "../../server/shyraq-talk.mjs";

/** The voice Shyraq speaks with: the page's guide voice, shared so he never talks over himself. */
export interface TalkVoice {
  activate: () => void;
  speak: (parts: GuideAudio[]) => Promise<VoiceOutcome>;
  prepare: (parts: GuideAudio[]) => Promise<void>;
  stop: () => void;
  subscribeVoiceLevel: SubscribeVoiceLevel;
}

/** What the child is reading, so questions about the book are answered from the page. */
export interface TalkContext { title?: string; page?: string; word?: string; scene?: string }

interface Props {
  language: Language;
  voice: TalkVoice;
  /**
   * The microphone, created inside the tap that opened this screen (VoiceCapture.begin()), so the
   * talk starts with that one tap. Without it a "Talk" button creates it here.
   */
  capture?: VoiceCapture | null;
  context?: TalkContext;
  /** "Read the page to me" leaves the talk and reads the page, where there is one. */
  readPage?: () => void;
  close: () => void;
}

const PAGE_COMMAND: Record<Language, RegExp> = {
  ru: /(прочитай|почитай|прочти)( мне)? (эту )?страниц/u,
  kk: /(бетті|бетін) оқы/u,
  en: /read( me)? (this |the )?page/u,
};

const moods: Record<TalkSession["state"], ShyraqMood> = {
  idle: "hello", greeting: "hello", listening: "listen", thinking: "think", speaking: "hello", goodbye: "encourage", ended: "hello",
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
 * (then the answer is his own scripted one, and the screen says so). Each turn's outcome and
 * timings go to anonymous telemetry (talkTelemetry.ts), never its audio or words.
 */
export function ShyraqTalk({ language, voice, capture, context, readPage, close }: Props) {
  const lines = talkLines[language];
  const [session, setSession] = useState<TalkSession>(startSession);
  const [notice, setNotice] = useState("");
  /** Timings of the turn in progress, for telemetry: listening, the speech itself, the transcript. */
  const timing = useRef<{ listenMs?: number; speechMs?: number; transcribeMs?: number }>({});
  /** The child's words are on their way to the speech server: "thinking" already, the microphone is quiet. */
  const [transcribing, setTranscribing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLParagraphElement>(null);
  const live = useRef<TalkSession>(session);
  const microphone = useRef<VoiceCapture | null>(capture ?? null);
  const listening = useRef<AbortController>();
  const speaking = useRef(0);
  const alive = useRef(true);
  /** When the child's last turn ended, to measure the wait until Shyraq's answer is heard. */
  const heardAt = useRef(0);
  const closeRef = useRef(close);
  closeRef.current = close;
  const readPageRef = useRef(readPage);
  readPageRef.current = readPage;

  const setLevel = useCallback((level: number) => {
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
    const step = reduceTalk(live.current, event, { language, title: context?.title });
    if (step.session === live.current && !step.effects.length) return;
    live.current = step.session;
    setSession(step.session);
    for (const effect of step.effects) runEffect.current(effect);
  }, [language, context?.title]);

  runEffect.current = (effect: TalkEffect) => {
    switch (effect.kind) {
      case "speak": {
        listening.current?.abort();
        const id = ++speaking.current;
        const measure = heardAt.current;
        let offset = 0;
        const parts: GuideAudio[] = effect.sentences.map(text => {
          const first = offset;
          offset += text.split(/\s+/u).filter(Boolean).length;
          return { language, text, follow: word => {
            if (speaking.current !== id) return;
            if (measure && first + word === 0 && root.current) {
              root.current.dataset.turnaround = String(Math.round(performance.now() - measure));
              heardAt.current = 0;
            }
            light(first + word);
          } };
        });
        void voice.speak(parts).then(() => { if (speaking.current === id) dispatch({ type: "spoken" }); });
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
        void answer(effect.question, effect.history, effect.turn);
        return;
      case "end":
        voice.stop();
        releaseMicrophone();
        // The goodbye has been said; leave the screen without another tap.
        window.setTimeout(() => { if (alive.current) closeRef.current(); }, effect.reason === "stopped" ? 0 : 400);
        return;
    }
  };

  /** One listen: wait for speech, cut at the pause, transcribe at once. */
  async function hear(stop: AbortController) {
    const mic = microphone.current;
    if (!mic?.isOpen) { reportTalkTurn({ cause: "no-input", language }); dispatch({ type: "fault", cause: "no-input" }); return; }
    const listenStarted = performance.now();
    const turn = await mic.listen(LISTEN_LIMITS, stop.signal, (level, speaking) => setLevel(speaking ? Math.max(.2, level) : level));
    if (stop.signal.aborted || listening.current !== stop) return;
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
      const timer = window.setTimeout(() => timeout.abort(), Math.max(0, deadline - performance.now()));
      try { text = await transcribePhrase(language, turn.segment, timeout.signal); failure = undefined; break; }
      catch (error) { failure = { error, timedOut: timeout.signal.aborted }; }
      finally { window.clearTimeout(timer); }
      if (failureCode(failure.error, failure.timedOut) !== "busy" || deadline - performance.now() < 2000) break;
      await new Promise(resolve => window.setTimeout(resolve, 600));
      if (listening.current !== stop || !alive.current) break;
    }
    setTranscribing(false);
    timing.current.transcribeMs = performance.now() - sent;
    if (listening.current !== stop || !alive.current) return;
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
    if (readPageRef.current && PAGE_COMMAND[language].test(text.toLocaleLowerCase(language))) {
      // Leaving to read the page is the answer.
      reportTalkTurn({ cause: "ok", language, ...timing.current });
      dispatch({ type: "stop" });
      readPageRef.current();
      return;
    }
    dispatch({ type: "heard", text });
  }

  /**
   * Gemini through the Bookser server, with the last turns and the page; Shyraq's own scripted
   * reply on any failure, marked so the screen can say the answer is his own.
   */
  async function answer(question: string, history: TalkTurn[], turn: number) {
    setNotice("");
    const body = { language, question, title: context?.title, page: context?.page, word: context?.word, scene: context?.scene, history };
    const report = { language, ...timing.current, historyTurns: history.length, hasPage: !!context?.page };
    const asked = performance.now();
    let text = "";
    let failure: { code: string; timedOut: boolean } | undefined;
    if (!LOCAL_DATA) failure = { code: "no-server", timedOut: false };
    else {
      const timeout = new AbortController();
      const timer = window.setTimeout(() => timeout.abort(), CHAT_TIMEOUT_MS);
      try {
        text = (await localRequest<{ answer: string }>("shyraq/chat", body, timeout.signal)).answer?.trim() ?? "";
        if (!text) failure = { code: "chat-unavailable", timedOut: false };
      } catch (error) {
        const code = failureCode(error, timeout.signal.aborted);
        failure = { code: code === "unavailable" && !timeout.signal.aborted ? "chat-unavailable" : code, timedOut: timeout.signal.aborted };
      } finally { window.clearTimeout(timer); }
    }
    const chatMs = performance.now() - asked;
    if (failure) {
      reportTalkTurn({ ...report, cause: failure.timedOut ? "chat-timeout" : "chat-failed", chatMs, code: failure.code });
      text = scriptedReply({ language, question, title: context?.title, page: context?.page, word: context?.word, scene: context?.scene });
    } else reportTalkTurn({ ...report, cause: "ok", chatMs, turnaroundMs: heardAt.current ? performance.now() - heardAt.current : undefined });
    dispatch({ type: "answered", text, turn, scripted: !!failure });
  }

  /** Open the microphone (asked once, kept open for the whole talk) and start the loop. */
  async function begin(mic: VoiceCapture) {
    microphone.current = mic;
    voice.activate();
    try { await mic.open(); }
    catch {
      // Refused or absent: Shyraq says so once and the screen closes (VoiceCaptureError).
      if (!alive.current) return;
      microphone.current = null;
      reportTalkTurn({ cause: "denied", language });
      dispatch({ type: "start" });
      dispatch({ type: "fault", cause: "denied" });
      return;
    }
    if (!alive.current) { mic.close(); return; }
    dispatch({ type: "start" });
    // The fixed lines, synthesised while Shyraq greets, so they play from memory later.
    void voice.prepare([lines.unheard, lines.transcribeFailed, lines.goodbye, lines.goodbyeSilent].map(text => ({ language, text })));
  }

  useLayoutEffect(() => {
    alive.current = true;
    // iPhone: play-and-record for the whole talk, from the first tap to the goodbye, so Shyraq's
    // voice and the microphone never fight over the session between turns.
    useForRecording(true, "talk");
    if (capture) void begin(capture);
    const onVisibility = () => { if (document.hidden) dispatch({ type: "stop" }); else reapplyAudioSession(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive.current = false;
      useForRecording(false, "talk");
      document.removeEventListener("visibilitychange", onVisibility);
      speaking.current++;
      voice.stop();
      releaseMicrophone();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The exit button keeps the keyboard focus on open and Escape leaves, as every sheet does.
  const exit = useRef<HTMLButtonElement>(null);
  useEffect(() => { exit.current?.focus({ preventScroll: true }); }, []);

  const state = session.state === "listening" && transcribing ? "thinking" : session.state;
  const status = state === "listening" ? lines.listening : state === "thinking" ? lines.thinking
    : state === "greeting" || state === "speaking" || state === "goodbye" ? lines.speaking : "";
  const words = session.saying.join(" ").split(/\s+/u).filter(Boolean);
  const onShyraq = () => {
    if (state === "idle" && !microphone.current) {
      const mic = VoiceCapture.begin();
      if (!mic) { setNotice(lines.noMicrophone); return; }
      void begin(mic);
      return;
    }
    dispatch({ type: "tap" });
  };

  return <div ref={root} className="shyraq-talk" role="dialog" aria-modal="true" aria-label={lines.title} lang={language}
    data-state={state} onKeyDown={event => { if (event.key === "Escape") dispatch({ type: "stop" }); }}>
    <h1 className="sr-only">{lines.title}</h1>
    <div className="shyraq-talk-stage">
      <button type="button" className="shyraq-talk-art" aria-label={state === "idle" ? lines.start : lines.tapHint} onClick={onShyraq}>
        <ShyraqAvatar subscribeVoiceLevel={voice.subscribeVoiceLevel} playing={state === "greeting" || state === "speaking" || state === "goodbye"} mood={moods[state]} />
      </button>
      {status && <p className="shyraq-talk-status" role="status" data-state={state}>
        {state === "listening" ? <Mic size={20} aria-hidden="true" /> : state === "thinking" ? <span className="shyraq-talk-dots" aria-hidden="true"><i /><i /><i /></span> : <Hand size={20} aria-hidden="true" />}
        {status}
      </p>}
    </div>
    <div className="shyraq-talk-words">
    <div className="guide-bubble shyraq-talk-bubble">
      {words.length
        ? <p ref={bubble} key={session.turn + ":" + session.saying.join("|")} className="guide-karaoke" aria-live="polite">
          {words.map((word, index) => <span key={index} data-k={index}>{word} </span>)}
        </p>
        : <p role="status">{notice || (state === "listening" ? lines.listening + "…" : state === "thinking" ? lines.thinking + "…" : lines.title)}</p>}
    </div>
    {session.heard !== undefined && <p className="shyraq-talk-heard" data-heard={session.heard ? "words" : "nothing"}>
      {session.heard ? lines.heardCaption(session.heard) : lines.heardNothing}</p>}
    {session.trouble && <p className="shyraq-talk-trouble" role="status" data-trouble={session.trouble}>{lines.troubleCopy[session.trouble]}</p>}
    {(state === "greeting" || state === "speaking") && <p className="shyraq-talk-hint">{lines.tapHint}</p>}
    </div>
    <button ref={exit} type="button" className="world-secondary shyraq-talk-exit" onClick={() => dispatch({ type: "stop" })}>{lines.stop}</button>
  </div>;
}
