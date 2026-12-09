import { useRef, useState, type FormEvent } from "react";
import { ArrowUp, Mic, Square } from "lucide-react";
import { useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import type { GuideAudio, SubscribeVoiceLevel, VoiceOutcome } from "@/hooks/useGuideVoice";
import type { Language } from "@/lib/types";
import { transcribePhrase } from "@/lib/speechService";
import { LOCAL_DATA, localRequest } from "@/lib/localData";
import { CloseButton, RoomSheet } from "./RoomControls";
import { ShyraqAvatar } from "./ShyraqAvatar";
import { scriptedReply } from "../../server/shyraq-talk.mjs";

export const shyraqCopy = {
  ru: {
    open: "Спросить Шырақа", close: "Закрыть", hello: "Помочь со словом или прочитать тебе всю страницу?",
    word: "Как звучит слово?", page: "Прочитай страницу", story: "Что на картинке?",
    placeholder: "Спроси о слове, странице или картинке", question: "Напиши свой вопрос", send: "Спросить",
    mic: "Спросить голосом", stopMic: "Готово", listening: "Говори, я слушаю…", wait: "Разбираю вопрос…",
    unknown: "Я помогу с выделенным словом, прочитаю страницу или расскажу о картинке. Что выбираешь?",
    noWord: "На этой странице больше нет выделенных слов.", noArt: "Давай представим сцену по тому, что прочитали.",
    wordReply: "Послушай, как звучит", audioError: "Давай ещё раз или выбери вопрос ниже.",
  },
  kk: {
    open: "Шырақтан сұра", close: "Жабу", hello: "Сөзді айтып берейін бе, әлде бүкіл бетті оқып берейін бе?",
    word: "Сөз қалай айтылады?", page: "Бетті оқып бер", story: "Суретте не бар?",
    placeholder: "Сөз, бет немесе сурет туралы сұра", question: "Сұрағыңды жаз", send: "Сұрау",
    mic: "Дауыстап сұрау", stopMic: "Дайын", listening: "Айта бер, тыңдап тұрмын…", wait: "Сұрағыңды тыңдап жатырмын…",
    unknown: "Белгіленген сөзді айта аламын, бетті оқып беремін немесе сурет туралы айтып беремін. Қайсысын таңдайсың?",
    noWord: "Бұл бетте белгіленген сөз қалмады.", noArt: "Оқығанымызды көз алдымызға елестетейік.",
    wordReply: "Қалай айтылатынын тыңдап көр", audioError: "Қайта сұрап көр немесе төменнен сұрақ таңда.",
  },
  en: {
    open: "Ask Shyraq", close: "Close", hello: "Would you like to hear a word or the whole page?",
    word: "How do I say this word?", page: "Read the page", story: "What’s in the picture?",
    placeholder: "Ask about the word, page, or picture", question: "Type your question", send: "Ask",
    mic: "Ask by voice", stopMic: "Done", listening: "Go on, I'm listening…", wait: "Listening to your question…",
    unknown: "I can say the highlighted word, read the page, or tell you about the picture. Which one?",
    noWord: "There are no more highlighted words on this page.", noArt: "Let’s picture the scene from the words we’ve read.",
    wordReply: "Listen to the word", audioError: "Try again or choose a question below.",
  },
};

type Intent = "word" | "page" | "story";
const intents: Intent[] = ["word", "page", "story"];
const commands = {
  ru: { word: /слов|произнош|произнест|звуч/u, page: /страниц|почитай|прочитай|прочти/u, story: /картин|иллюстрац|рисун/u },
  kk: { word: /сөз|айтыла|дыбыс/u, page: /бетті|бетін|оқып|оқыш/u, story: /сурет|бейне/u },
  en: { word: /word|pronounc|say this/u, page: /page|read/u, story: /picture|image|artwork/u },
};

interface Props {
  language: Language;
  profileId: string;
  /** The highlighted word on the page; empty outside a book. */
  word: string;
  scene?: string;
  playing: boolean;
  subscribeVoiceLevel: SubscribeVoiceLevel;
  play: (parts: GuideAudio[]) => Promise<VoiceOutcome>;
  /** Outside a book (home, the shelf) there is no page: the word/page/picture choices are hidden. */
  readPage?: () => void;
  /** His first line; by default the reading-screen offer of a word or the page. */
  hello?: string;
  close: () => void;
  /** The story and the page, so Shyraq can talk about what the child is reading. */
  title?: string;
  page?: string;
}

export function ShyraqDialog({ language, profileId, word, scene, playing, subscribeVoiceLevel, play, readPage, close, title, page, hello }: Props) {
  const c = shyraqCopy[language];
  const [answer, setAnswer] = useState(hello ?? c.hello);
  const [question, setQuestion] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Intent>();

  function reply(intent?: Intent) {
    setNotice("");
    setSelected(intent);
    if (intent === "page") { readPage?.(); return; }
    if (intent === "word" && word) {
      setAnswer(`${c.wordReply} «${word}».`);
      void play([{ language, text: word, slow: true }]);
      return;
    }
    const text = intent === "story" ? scene || c.noArt : intent === "word" ? c.noWord : c.unknown;
    setAnswer(text);
    void play([{ language, text }]);
  }

  const [thinking, setThinking] = useState(false);
  const micButton = useRef<HTMLButtonElement>(null);

  /**
   * A free question: Gemini through the Bookser server where it runs (the VPS), otherwise, and on
   * any failure, Shyraq's own scripted reply about this book (shyraq-talk.mjs). Either way the
   * reply is at most two sentences and is spoken with Shyraq's voice.
   */
  async function converse(question: string) {
    setNotice("");
    setSelected(undefined);
    setThinking(true);
    setAnswer(c.wait);
    const turn = { language, question, title, page, word, scene };
    let text: string;
    try {
      if (!LOCAL_DATA) throw new Error("no server chat");
      text = (await localRequest<{ answer: string }>("shyraq/chat", turn)).answer;
      if (!text) throw new Error("empty");
    } catch { text = scriptedReply(turn); }
    setThinking(false);
    setAnswer(text);
    void play([{ language, text }]);
  }

  function recognize(text: string) {
    const question = text.trim();
    if (!question) {
      // Nothing heard: a hint in Shyraq's voice, never a silent failure.
      const unheard = scriptedReply({ language, question: "" });
      setNotice(unheard);
      void play([{ language, text: unheard }]);
      return;
    }
    const input = question.toLocaleLowerCase(language);
    const intent = readPage && intents.find(intent => commands[language][intent].test(input));
    if (intent) { reply(intent); return; }
    void converse(question);
  }

  // Speech to speech: one tap opens the microphone, it closes by itself when the child stops
  // talking (a second tap closes it at once), the question is transcribed on the server and
  // the reply comes back in Shyraq's voice.
  const clip = useRecordedPhrase(!!profileId, profileId, language, 6,
    (segment, signal) => transcribePhrase(language, segment, signal), recognize,
    message => setNotice(message),
    { endSilence: 0.9, onLevel: level => micButton.current?.style.setProperty("--voice-level", level.toFixed(2)) });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (clip.stage !== "idle") return;
    recognize(question);
    setQuestion("");
  }

  return <RoomSheet title={c.open} onClose={close} returnFocus=".shyraq-chat-trigger" className="shyraq-dialog story-explorer space-y-3">
    <div lang={language} className="space-y-3">
      <header className="sheet-heading"><h2>{c.open}</h2><CloseButton label={c.close} onClick={close} /></header>
      <ShyraqAvatar playing={playing} subscribeVoiceLevel={subscribeVoiceLevel}
        mood={clip.stage === "recording" ? "listen" : clip.stage === "transcribing" || thinking ? "think" : selected ? "encourage" : "hello"} />
      <p className="shyraq-reply" role="status">{answer}</p>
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
