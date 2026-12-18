import { useGuidePreferences } from "./GuidePreferences";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, Mic, Square } from "lucide-react";
import { RECORDING_COPY } from "@/lib/readerCopy";
import { useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import type { GuideAudio, SubscribeVoiceLevel, VoiceOutcome } from "@/hooks/useGuideVoice";
import type { Language } from "@/lib/types";
import { transcribePhrase } from "@/lib/speechService";
import { LOCAL_DATA, localRequest } from "@/lib/localData";
import { CloseButton, RoomSheet } from "./RoomControls";
import { ConversationFlame, flameTone } from "@/lib/flameResponse";
import { ShyraqAvatar } from "./ShyraqAvatar";
import { getBookserReply, readingRequest, retryCopy, type ChatResponse } from "@/lib/bookserConversation";
import { capHistory, CHAT_TIMEOUT_MS, talkLines, type TalkTurn } from "@/lib/talkSession";
import { shyraqCopy } from "@/lib/shyraqDialogCopy";

export { shyraqCopy };

type Intent = "word" | "page" | "story";
const intents: Intent[] = ["word", "page", "story"];
interface Props {
  language: Language;
  bookLanguage?: Language;
  profileId: string;
  /** The highlighted word on the page; empty outside a book. */
  word: string;
  scene?: string;
  playing: boolean;
  readingLight?: number;
  subscribeVoiceLevel: SubscribeVoiceLevel;
  /** automatic: a line the child did not tap for; it waits for the current line instead of cutting it. */
  play: (parts: GuideAudio[], options?: { automatic?: boolean }) => Promise<VoiceOutcome>;
  /** Outside a book (home, the shelf) there is no page: the word/page/picture choices are hidden. */
  readPage?: () => void;
  /** His first line; by default the reading-screen offer of a word or the page. */
  hello?: string;
  close: () => void;
  /** The story and the page, so Shyraq can talk about what the child is reading. */
  title?: string;
  page?: string;
}

export function ShyraqDialog({ language, bookLanguage = language, profileId, word, scene, playing, readingLight, subscribeVoiceLevel, play, readPage, close, title, page, hello }: Props) {
  const { effects, spoken } = useGuidePreferences();
  const c = shyraqCopy[language];
  const [flame] = useState(() => new ConversationFlame());
  const [answer, setAnswer] = useState(hello ?? c.hello);
  // Only this open conversation. Late replies must not speak over a new
  // question, follow a language change or escape the closed sheet.
  const history = useRef<TalkTurn[]>([]);
  const pending = useRef<AbortController>();
  const [question, setQuestion] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Intent>();

  function reply(intent?: Intent) {
    pending.current?.abort();
    pending.current = undefined;
    setRetry("");
    setThinking(false);
    history.current = [];
    flame.respond("");
    setNotice("");
    setSelected(intent);
    if (intent === "page") { readPage?.(); return; }
    if (intent === "word" && word) {
      setAnswer(`${c.wordReply} «${word}».`);
      void play([{ language: bookLanguage, text: word, slow: true }]);
      return;
    }
    const text = intent === "story" ? scene || c.noArt : intent === "word" ? c.noWord : c.unknown;
    setAnswer(text);
    void play([{ language: intent === "story" && scene ? bookLanguage : language, text }]);
  }

  const [retry, setRetry] = useState("");
  const [thinking, setThinking] = useState(false);
  useEffect(() => {
    const opening = hello ?? c.hello;
    history.current = opening.includes("?") ? [{ role: "shyraq", text: opening }] : [];
    setAnswer(opening);
    setRetry("");
    setThinking(false);
    return () => { pending.current?.abort(); pending.current = undefined; };
  }, [language, profileId, title, hello, c.hello]);
  const micButton = useRef<HTMLButtonElement>(null);

  async function converse(question: string) {
    setNotice("");
    setRetry("");
    setSelected(undefined);
    setThinking(true);
    setAnswer(c.wait);
    pending.current?.abort();
    const request = pending.current = new AbortController();
    const timer = window.setTimeout(() => request.abort(), CHAT_TIMEOUT_MS);
    const turn = { language, question, title, page, word, scene, history: history.current };
    try {
      const reply = await getBookserReply(turn, () => LOCAL_DATA
        ? localRequest<ChatResponse>("shyraq/chat", turn, request.signal)
        : Promise.reject({ code: "no-server" }));
      if (pending.current !== request) return;
      if (!reply.guarded) history.current = capHistory([...turn.history, { role: "child", text: question }, { role: "shyraq", text: reply.text }]);
      flame.cue = reply.cue;
      setAnswer(reply.text);
      void play([{ language, text: reply.text, mood: flameTone(reply.cue, reply.mood) }]);
    } catch (error) {
      if (pending.current !== request) return;
      const limited = (error as { code?: string })?.code === "chat-limit";
      flame.respond("");
      setAnswer(limited ? retryCopy[language].later : retryCopy[language].failed);
      if (!limited) setRetry(question);
    } finally {
      window.clearTimeout(timer);
      if (pending.current === request) { pending.current = undefined; setThinking(false); }
    }
  }

  function recognize(text: string) {
    const question = text.trim();
    flame.respond(question);
    if (!question) {
      // Nothing heard: a hint in Shyraq's voice, never a silent failure.
      const unheard = talkLines[language].unheard;
      setNotice(unheard);
      void play([{ language, text: unheard }]);
      return;
    }
    const intent = readPage && readingRequest(language, question);
    if (intent) { reply(intent); return; }
    void converse(question);
  }

  // Speech to speech: one tap opens the microphone, it closes by itself when the child stops
  // talking (a second tap closes it at once), the question is transcribed on the server and
  // the reply comes back in Shyraq's voice.
  const clip = useRecordedPhrase(!!profileId, profileId, language, 6,
    (segment, signal) => transcribePhrase(language, segment, signal), recognize,
    (_message, problem) => setNotice(RECORDING_COPY[language][problem]),
    { endSilence: 0.9, observe: flame.listen, onLevel: (level, speaking) => {
      if (!speaking) flame.respond("");
      micButton.current?.style.setProperty("--voice-level", level.toFixed(2));
    } });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (clip.stage !== "idle") return;
    recognize(question);
    setQuestion("");
  }

  return <RoomSheet title={c.open} onClose={close} returnFocus=".shyraq-chat-trigger" className="shyraq-dialog story-explorer space-y-3">
    <div lang={language} className="space-y-3">
      <header className="sheet-heading"><h2>{c.open}</h2><CloseButton label={c.close} onClick={close} /></header>
      <ShyraqAvatar readingLight={readingLight} tickleSound={effects && spoken && clip.stage === "idle" && !thinking && language} conversation={flame} playing={playing} subscribeVoiceLevel={subscribeVoiceLevel}
        mood={clip.stage === "recording" ? "listen" : clip.stage === "transcribing" || thinking ? "think" : selected ? "encourage" : "hello"} />
      <p className="shyraq-reply" role="status">{answer}</p>
      {retry && <button type="button" className="world-secondary" disabled={clip.stage !== "idle"}
        onClick={() => recognize(retry)}>{retryCopy[language].retry}</button>}
      {readPage && <div className="shyraq-options">
        {intents.map(intent => <button key={intent} type="button" aria-pressed={selected === intent}
          disabled={clip.stage !== "idle"} onClick={() => reply(intent)}>{c[intent]}</button>)}
      </div>}
      <form className="shyraq-form" onSubmit={submit}>
        <input aria-label={readPage ? c.placeholder : c.question} placeholder={readPage ? c.placeholder : c.question} value={question}
          maxLength={180} onChange={event => setQuestion(event.target.value)} />
        <button className="round-control" aria-label={c.send} disabled={!question.trim() || clip.stage !== "idle"}>
          <ArrowUp size={20} aria-hidden="true" />
        </button>
      </form>
      {profileId && <button ref={micButton} type="button" className="world-secondary w-full shyraq-mic" data-stage={clip.stage}
        disabled={playing || clip.stage === "requesting" || clip.stage === "transcribing" || thinking}
        onClick={() => { setNotice(""); void clip.toggle(); }}>
        {clip.stage === "recording" ? <Square size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
        {clip.stage === "recording" ? c.stopMic : clip.stage === "idle" ? c.mic : c.wait}
      </button>}
      {clip.stage === "recording" && <p role="status" className="shyraq-listening">{c.listening}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  </RoomSheet>;
}
