import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BookOpen, Mic, Pause, RotateCcw, SkipForward, Square } from "lucide-react";
import { KaraokeText } from "@/components/KaraokeText";
import { useSpeechReader } from "@/hooks/useSpeechReader";
import { phraseRecordingAvailable, useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import { engineText, PRONUNCIATION_COPY, READER_COPY, RECORDING_COPY } from "@/lib/readerCopy";
import { respectManualScroll } from "@/lib/readerViewport";
import { PHRASE_SECONDS, SPEECH_SERVICE_ENABLED, transcribePhrase } from "@/lib/speechService";
import { SPEECH_LANG_TAGS, type Language } from "@/lib/types";
import type { Passage, RoundScore } from "./passages";
import { retellCoverage, RoundReading, storyEvidence } from "./roundScore";
import "./round.css";

const copy = {
  ru: {
    step: "Чтение", hint: "Нажми на микрофон и прочитай рассказ вслух. Запомни, что произошло.",
    stuck: "Повтори выделенное слово. Можно его пропустить.", skip: "Пропустить слово",
    quiet: "Нужно прочитать хотя бы половину рассказа. Подойди ближе к микрофону и попробуй ещё раз.",
    retell: "Перескажи своими словами", prompt: ["С чего всё началось?", "Что случилось потом?", "Чем закончилась история?"],
    part: "Говори по одной фразе. На каждую есть 8 секунд.", start: "Рассказать", add: "Добавить фразу",
    saved: "Я услышал твой рассказ!", done: "Завершить ход", retry: "Рассказать заново",
    short: "Не расслышал фразу. Скажи хотя бы два слова.", heard: "Фразы", time: "с",
  },
  kk: {
    step: "Оқу", hint: "Микрофонды басып, әңгімені дауыстап оқы. Оқиғаны есте сақта.",
    stuck: "Белгіленген сөзді қайтала. Қаласаң, өткізіп жібер.", skip: "Сөзді өткізу",
    quiet: "Әңгіменің кемінде жартысын оқу керек. Микрофонға жақындап, тағы бір рет оқып көр.",
    retell: "Өз сөзіңмен айтып бер", prompt: ["Оқиға қалай басталды?", "Содан кейін не болды?", "Оқиға қалай аяқталды?"],
    part: "Бір сөйлемнен айтып бер. Әр сөйлемге 8 секунд беріледі.", start: "Айтып беру", add: "Сөйлем қосу",
    saved: "Әңгімеңді тыңдап шықтым!", done: "Кезекті аяқтау", retry: "Қайта айтып беру",
    short: "Анық естімедім. Кемінде екі сөз айтшы.", heard: "Сөйлемдер", time: "с",
  },
  en: {
    step: "Reading", hint: "Tap the mic and read the story aloud. Remember what happens.",
    stuck: "Try the highlighted word again. You can also skip it.", skip: "Skip this word",
    quiet: "Read at least half the story to move on. Move closer to the mic and try again.",
    retell: "Tell it in your own words", prompt: ["How did it start?", "What happened next?", "How did it end?"],
    part: "Say one sentence at a time. You have 8 seconds for each one.", start: "Start telling", add: "Add a sentence",
    saved: "I heard your story!", done: "Finish my turn", retry: "Tell it again",
    short: "I didn’t catch that. Try saying at least two words.", heard: "Sentences", time: "s",
  },
};

type Props = { language: Language; passage: Passage; onDone: (score: RoundScore) => void };
type Reading = Omit<RoundScore, "retell">;

export default function Round({ language, passage, onDone }: Props) {
  const [reading, setReading] = useState<Reading | null>(null);
  const [redo, setRedo] = useState(0);
  // Reset the actual microphone, cursor, and the engine's clock on a retry.
  // Unmount the reader before opening dictation, including on a shared phone.
  return <section className="ar-round" lang={language}>
    {reading
      ? <Retell language={language} passage={passage} reading={reading} onDone={onDone} />
      : <Read key={redo} language={language} passage={passage} onRead={setReading} restart={() => setRedo(n => n + 1)} />}
  </section>;
}

function Read({ language, passage, onRead, restart }: Omit<Props, "onDone"> & {
  onRead: (value: Reading) => void; restart: () => void;
}) {
  const c = copy[language], labels = READER_COPY[language];
  const words = useMemo(() => passage.text.split(/\s+/u), [passage]);
  const tally = useMemo(() => new RoundReading(words.length), [words]);
  const elapsed = useRef(0);
  const [retry, setRetry] = useState(false);
  const [stuck, setStuck] = useState(false);
  const reader = useSpeechReader({
    words, markPage: passage.title, lang: SPEECH_LANG_TAGS[language], serverEnabled: SPEECH_SERVICE_ENABLED,
    onWordsVerified: indices => tally.accept(indices),
    onProgress: progress => { elapsed.current = progress.elapsedMs; },
    onPageComplete: () => {
      // The hook synchronises the elapsed time before notifying completion.
      const score = tally.score(elapsed.current);
      reader.pause();
      if (score) onRead(score);
      else setRetry(true);
    },
  });
  const { pause, isStarting, isListening } = reader;
  useEffect(respectManualScroll, []);
  useEffect(() => {
    const hide = () => { if (document.hidden) pause(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", pause);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", pause);
    };
  }, [pause]);

  // Pause a forgotten microphone. A hesitant reader can resume, or skip
  // one difficult word without receiving credit for it.
  useEffect(() => {
    if (!isListening) { setStuck(false); return; }
    let suggest: number, stop: number;
    const clear = () => { window.clearTimeout(suggest); window.clearTimeout(stop); };
    const unsubscribe = reader.subscribeCursor(() => {
      clear();
      setStuck(false);
      suggest = window.setTimeout(() => setStuck(true), 6500);
      stop = window.setTimeout(pause, 45_000);
    });
    return () => { clear(); unsubscribe(); };
  }, [reader.subscribeCursor, isListening, pause]);

  const canSkip = isListening && (stuck || !!reader.issue);
  const ready = reader.isSupported && SPEECH_SERVICE_ENABLED && phraseRecordingAvailable();
  const error = !ready ? labels.unsupported : retry ? c.quiet : engineText(language, reader.speechError);
  const status = isStarting ? (reader.deviceStage === "model" ? labels.preparing : labels.mic)
    : canSkip ? c.stuck : isListening ? labels.listening : reader.elapsedMs ? labels.pause : c.hint;
  return <>
    <div className="ar-round-step"><BookOpen aria-hidden size={20} />1 / 2 · {c.step}
      <span>{reader.wordsRead} / {words.length}</span>
    </div>
    <h2>{passage.title}</h2>
    <div className="ar-round-page">
      <div className="reading-canvas"><KaraokeText words={words} fontSizePx={22} registerWordEl={reader.registerWordEl}
        language={language} guideLanguage={language} spokenIndex={null}/></div>
    </div>
    <p role="status" className="ar-round-hint">{error ?? status}</p>
    {ready && <div className="ar-round-actions">
      {retry ? <button type="button" className="ar-round-main" onClick={restart}><RotateCcw />{labels.restart}</button>
        : isStarting || isListening
          ? <button type="button" className="ar-round-main" onClick={pause}><Pause />{isStarting ? labels.cancel : labels.pause}</button>
          : <button type="button" className="ar-round-main" onClick={reader.start}><Mic />{reader.elapsedMs ? labels.continue : labels.read}</button>}
      {canSkip && <button type="button" onClick={reader.skipWord}><SkipForward/>{c.skip}</button>}
    </div>}
  </>;
}

function Retell({ language, passage, reading, onDone }: Props & { reading: Reading }) {
  const c = copy[language], labels = READER_COPY[language];
  const [notice, setNotice] = useState("");
  const [parts, setParts] = useState<number[]>([]);
  const [seconds, setSeconds] = useState(PHRASE_SECONDS);
  const submitted = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const full = parts.length >= c.prompt.length;
  // Only the normal Bookser speech recogniser receives audio. The recogniser's
  // response is reduced to a bitmask before it reaches component state.
  const clip = useRecordedPhrase(!full, "arena", passage.title, PHRASE_SECONDS,
    async (segment, signal) => storyEvidence(passage, await transcribePhrase(language, segment, signal)),
    mask => {
      if (mask === null) setNotice(c.short);
      else setParts(current => [...current, mask]);
    },
    (_message, problem) => setNotice(RECORDING_COPY[language][problem]));
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    if (clip.stage !== "recording") return;
    const end = performance.now() + PHRASE_SECONDS * 1000;
    const id = window.setInterval(() => setSeconds(Math.max(0, Math.ceil((end - performance.now()) / 1000))), 200);
    return () => clearInterval(id);
  }, [clip.stage]);

  const ready = clip.stage === "idle";
  const recording = clip.stage === "recording";
  const button = clip.stage === "requesting" ? labels.mic
    : clip.stage === "transcribing" ? PRONUNCIATION_COPY[language].checking : parts.length ? c.add : c.start;
  function finish() {
    if (!ready || submitted.current || !parts.length) return;
    submitted.current = true;
    onDone({ ...reading, retell: retellCoverage(passage, parts.reduce((a, b) => a | b, 0)) });
  }
  return <>
    <div className="ar-round-step"><Mic aria-hidden size={20} />2 / 2 · {c.heard}
      <span>{parts.length} / {c.prompt.length}</span>
    </div>
    <h2 ref={title} tabIndex={-1}>{c.retell}</h2>
    <div className="ar-round-prompt" aria-live="polite">
      <b>{full ? c.saved : c.prompt[parts.length]}</b>
      {!full && <p>{c.part}</p>}
    </div>
    {notice && <p role="status" className="ar-round-hint">{notice}</p>}
    <div className="ar-round-actions">
      {!full && <button type="button" className="ar-round-main" disabled={!ready && !recording}
        onClick={() => {
          setNotice("");
          if (ready) setSeconds(PHRASE_SECONDS);
          void clip.toggle();
        }}>
        {recording ? <Square fill="currentColor" /> : <Mic />}
        {recording ? <>{PRONUNCIATION_COPY[language].stop} · {seconds} {c.time}</> : button}
      </button>}
      {parts.length > 0 && ready && <>
        <button type="button" className={full ? "ar-round-main" : ""} onClick={finish}>{c.done}<ArrowRight /></button>
        <button type="button" className="ar-round-retry" onClick={() => { setNotice(""); setParts([]); }}>
          <RotateCcw />{c.retry}
        </button>
      </>}
    </div>
  </>;
}
