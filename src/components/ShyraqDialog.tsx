import { useState, type FormEvent } from "react";
import { ArrowUp, Mic, Pause } from "lucide-react";
import { useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import type { GuideAudio, SubscribeVoiceLevel, VoiceOutcome } from "@/hooks/useGuideVoice";
import type { Language } from "@/lib/types";
import { transcribePhrase } from "@/lib/speechService";
import { LOCAL_DATA, localRequest } from "@/lib/localData";
import { CloseButton, RoomSheet } from "./RoomControls";
import { ShyraqAvatar } from "./ShyraqAvatar";

export const shyraqCopy = {
  ru: {
    open: "Спросить Шырақа", close: "Закрыть", hello: "Помочь со словом или прочитать тебе всю страницу?",
    word: "Как звучит слово?", page: "Прочитай страницу", story: "Что на картинке?",
    placeholder: "Спроси о слове, странице или картинке", send: "Спросить",
    mic: "Спросить голосом", stopMic: "Готово", wait: "Разбираю вопрос…",
    unknown: "Я помогу с выделенным словом, прочитаю страницу или расскажу о картинке. Что выбираешь?",
    noWord: "На этой странице больше нет выделенных слов.", noArt: "Давай представим сцену по тому, что прочитали.",
    wordReply: "Послушай, как звучит", audioError: "Давай ещё раз или выбери вопрос ниже.",
  },
  kk: {
    open: "Шырақтан сұра", close: "Жабу", hello: "Сөзді айтып берейін бе, әлде бүкіл бетті оқып берейін бе?",
    word: "Сөз қалай айтылады?", page: "Бетті оқып бер", story: "Суретте не бар?",
    placeholder: "Сөз, бет немесе сурет туралы сұра", send: "Сұрау",
    mic: "Дауыстап сұрау", stopMic: "Дайын", wait: "Сұрағыңды тыңдап жатырмын…",
    unknown: "Белгіленген сөзді айта аламын, бетті оқып беремін немесе сурет туралы айтып беремін. Қайсысын таңдайсың?",
    noWord: "Бұл бетте белгіленген сөз қалмады.", noArt: "Оқығанымызды көз алдымызға елестетейік.",
    wordReply: "Қалай айтылатынын тыңдап көр", audioError: "Қайта сұрап көр немесе төменнен сұрақ таңда.",
  },
  en: {
    open: "Ask Shyraq", close: "Close", hello: "Would you like to hear a word or the whole page?",
    word: "How do I say this word?", page: "Read the page", story: "What’s in the picture?",
    placeholder: "Ask about the word, page, or picture", send: "Ask",
    mic: "Ask by voice", stopMic: "Done", wait: "Listening to your question…",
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
  word: string;
  scene?: string;
  playing: boolean;
  subscribeVoiceLevel: SubscribeVoiceLevel;
  play: (parts: GuideAudio[]) => Promise<VoiceOutcome>;
  readPage: () => void;
  close: () => void;
  /** The story and the page, so Shyraq can talk about what the child is reading. */
  title?: string;
  page?: string;
}

export function ShyraqDialog({ language, profileId, word, scene, playing, subscribeVoiceLevel, play, readPage, close, title, page }: Props) {
  const c = shyraqCopy[language];
  const [answer, setAnswer] = useState(c.hello);
  const [question, setQuestion] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Intent>();

  function reply(intent?: Intent) {
    setNotice("");
    setSelected(intent);
    if (intent === "page") { readPage(); return; }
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

  /** A free question goes to Gemini through the Bookser server; any failure falls back to the built-in reply. */
  async function converse(question: string) {
    setNotice("");
    setSelected(undefined);
    setThinking(true);
    setAnswer(c.wait);
    try {
      const { answer: text } = await localRequest<{ answer: string }>("shyraq/chat", { language, question, title, page, word, scene });
      setAnswer(text);
      void play([{ language, text }]);
    } catch { reply(); }
    finally { setThinking(false); }
  }

  function recognize(text: string) {
    if (!text.trim()) { setNotice(c.audioError); return; }
    const input = text.toLocaleLowerCase(language);
    const intent = intents.find(intent => commands[language][intent].test(input));
    if (!intent && LOCAL_DATA) { void converse(text.trim()); return; }
    reply(intent);
  }

  const clip = useRecordedPhrase(!!profileId, profileId, language, 5,
    (segment, signal) => transcribePhrase(language, segment, signal), recognize, () => setNotice(c.audioError));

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
      <div className="shyraq-options">
        {intents.map(intent => <button key={intent} type="button" aria-pressed={selected === intent}
          disabled={clip.stage !== "idle"} onClick={() => reply(intent)}>{c[intent]}</button>)}
      </div>
      <form className="shyraq-form" onSubmit={submit}>
        <input aria-label={c.placeholder} placeholder={c.placeholder} value={question}
          maxLength={180} onChange={event => setQuestion(event.target.value)} />
        <button className="round-control" aria-label={c.send} disabled={!question.trim() || clip.stage !== "idle"}>
          <ArrowUp size={20} aria-hidden="true" />
        </button>
      </form>
      {profileId && <button type="button" className="world-secondary w-full"
        disabled={playing || clip.stage === "requesting" || clip.stage === "transcribing"}
        onClick={() => { setNotice(""); void clip.toggle(); }}>
        {clip.stage === "recording" ? <Pause size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
        {clip.stage === "recording" ? c.stopMic : clip.stage === "idle" ? c.mic : c.wait}
      </button>}
      {notice && <p role="status">{notice}</p>}
    </div>
  </RoomSheet>;
}
