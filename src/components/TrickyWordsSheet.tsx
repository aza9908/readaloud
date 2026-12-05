import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Mic, Rows3, Square, Volume2 } from "lucide-react";
import { useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import type { GuideAudio, SubscribeVoiceLevel, VoiceOutcome } from "@/hooks/useGuideVoice";
import type { Language } from "@/lib/types";
import { transcribePhrase } from "@/lib/speechService";
import { hearWord, type TrickyWord } from "@/lib/trickyWords";
import { stuckLine, WARMUP_INTRO, WARMUP_SKIP, WARMUP_STEP, WARMUP_WHY, YOUR_TURN } from "@/lib/shyraqLines";
import { explainWarmupOnce } from "@/lib/firstRun";
import { maskProfanity } from "../../server/profanity.mjs";
import { spokenWord, stressOf, syllablePlan } from "@/lib/pronunciation";
import { CloseButton, RoomSheet } from "./RoomControls";
import { ShyraqAvatar, type ShyraqMood } from "./ShyraqAvatar";

const copy = {
  ru: { title: "Разминка: трудные слова", glossary: "Словарик трудных слов", intro: "Послушай слово, потом скажи его сам.",
    listen: "Послушать", slow: "Медленно", say: "Скажи сам", stop: "Готово", checking: "Слушаю…", yes: "Отлично! Слово твоё.",
    read: "Я прочитал", start: "Читать книгу", close: "Закрыть", practised: "уже было трудным", prev: "Назад", next: "Дальше",
    done: (n: number, total: number) => `Готово ${n} из ${total}`, finish: "Разминка пройдена! Теперь эти слова тебе знакомы.",
    silent: "Я ничего не услышал. Нажми на микрофон и скажи слово погромче.", heard: (said: string) => `Я услышал «${said}». Попробуй ещё раз.` },
  kk: { title: "Жаттығу: қиын сөздер", glossary: "Қиын сөздер сөздігі", intro: "Сөзді тыңда, сосын өзің айт.",
    listen: "Тыңдау", slow: "Баяу", say: "Өзің айт", stop: "Дайын", checking: "Тыңдап тұрмын…", yes: "Керемет! Сөз сенікі.",
    read: "Оқыдым", start: "Кітапты оқу", close: "Жабу", practised: "бұрын қиын болған", prev: "Артқа", next: "Әрі қарай",
    done: (n: number, total: number) => `${total} сөздің ${n}-і дайын`, finish: "Жаттығу аяқталды! Енді бұл сөздер саған таныс.",
    silent: "Мен ештеңе естімедім. Микрофонды басып, сөзді қаттырақ айт.", heard: (said: string) => `Мен «${said}» деп естідім. Тағы бір рет байқап көр.` },
  en: { title: "Warm-up: tricky words", glossary: "Tricky words glossary", intro: "Listen to the word, then say it yourself.",
    listen: "Listen", slow: "Slowly", say: "Say it", stop: "Done", checking: "Listening…", yes: "Great! That word is yours.",
    read: "I read it", start: "Read the book", close: "Close", practised: "was tricky before", prev: "Back", next: "Next",
    done: (n: number, total: number) => `${n} of ${total} done`, finish: "Warm-up done! Now these words are your friends.",
    silent: "I didn't hear anything. Tap the microphone and say the word a little louder.", heard: (said: string) => `I heard "${said}". Try once more.` },
};

/** Labels of the teaching pronunciation (kept apart from the sheet's explanation copy). */
const sayCopy = {
  ru: { syllables: "По слогам", tapWord: (word: string) => `${word}: нажми, чтобы послушать медленно` },
  kk: { syllables: "Буынға бөліп", tapWord: (word: string) => `${word}: баяу тыңдау үшін бас` },
  en: { syllables: "By syllables", tapWord: (word: string) => `${word}: tap to hear it slowly` },
};

/**
 * Bookbot-style warm-up before a book, and the pronunciation glossary during it.
 * The child hears each tricky word, sees it in syllables and says it; the microphone closes on
 * its own when they stop, the server transcribes the attempt and hearWord (trickyWords.ts)
 * decides: said, a different word, or silence. Each answer gets its own hint, so a child is
 * never left with a silent failure.
 */
export function TrickyWordsSheet({ language, guideLanguage, words, canRecord, profileId, playing, subscribeVoiceLevel, play, close, glossary = false, autoSpeak = true }: {
  language: Language;
  guideLanguage: Language;
  words: TrickyWord[];
  canRecord: boolean;
  profileId: string;
  playing: boolean;
  subscribeVoiceLevel: SubscribeVoiceLevel;
  play: (parts: GuideAudio[]) => Promise<VoiceOutcome>;
  close: () => void;
  glossary?: boolean;
  /** Off when the parent turned voice hints off: then the listen button glows instead. */
  autoSpeak?: boolean;
}) {
  const c = copy[guideLanguage];
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState<Set<number>>(new Set());
  const [misses, setMisses] = useState(0);
  const [notice, setNotice] = useState("");
  const current = words[index];
  // Teaching pronunciation (pronunciation.ts): slow, stressed, and syllable by syllable.
  const stress = current ? stressOf(current.word, language) : { letters: [], source: "default" as const };
  const spoken = current ? spokenWord(current.word, language, stress) : "";
  const plan = current ? syllablePlan(current.word, language) : [];
  const playSlow = () => play([{ language, text: spoken, slow: true }]);
  const playSyllables = () => play([{ language, text: current.word, slow: true, syllables: plan.map(part => part.spoken) }]);
  const allDone = done.size === words.length && words.length > 0;
  const [needsTap, setNeedsTap] = useState(false);
  const introduced = useRef(false);

  // Shyraq leads: he introduces the warm-up, then says every word as it comes up.
  useEffect(() => {
    if (!current) return;
    if (!autoSpeak) { setNeedsTap(true); return; }
    const parts: GuideAudio[] = [];
    if (!glossary && !introduced.current && explainWarmupOnce()) parts.push({ language: guideLanguage, text: WARMUP_INTRO[guideLanguage] });
    introduced.current = true;
    // Every word is first said at teaching speed, with its stress: at normal pace it went by too fast.
    parts.push({ language, text: spoken, slow: true }, { language: guideLanguage, text: YOUR_TURN[guideLanguage] });
    let cancelled = false;
    void play(parts).then(outcome => { if (!cancelled && outcome === "unavailable") setNeedsTap(true); });
    return () => { cancelled = true; };
  }, [index]);

  function succeed() {
    setDone(previous => new Set(previous).add(index));
    setMisses(0);
    setNotice(c.yes);
    if (index + 1 < words.length) window.setTimeout(() => { setIndex(i => Math.min(i + 1, words.length - 1)); setNotice(""); }, 1300);
  }

  /** Seconds of quiet that end the recording; a second tap on the button still ends it at once. */
  const END_SILENCE = 0.8;
  const clip = useRecordedPhrase(canRecord, profileId, "tricky/" + current?.key, 5,
    (segment, signal) => transcribePhrase(language, segment, signal),
    transcript => {
      const hearing = hearWord(transcript, current.word);
      if (hearing === "said") { succeed(); return; }
      if (hearing === "silent") {
        // Nothing reached the recogniser: a technical hint, not a miss against the child.
        setNotice(c.silent);
        void play([{ language: guideLanguage, text: c.silent }]);
        return;
      }
      const attempts = misses + 1;
      setMisses(attempts);
      const said = maskProfanity(transcript).replace(/\[unk\]|\*{3}/gu, " ").replace(/\s+/gu, " ").trim().split(" ").slice(0, 3).join(" ");
      const line = stuckLine(guideLanguage, attempts + 1, index);
      setNotice(said && attempts === 1 ? c.heard(said) + " " + line : line);
      void play([{ language: guideLanguage, text: line }, { language, text: spoken, slow: true }]);
    },
    message => setNotice(message), { endSilence: END_SILENCE });

  if (!current) return null;
  const mood: ShyraqMood = clip.stage === "recording" ? "listen" : clip.stage === "transcribing" ? "think"
    : allDone ? "celebrate" : done.has(index) ? "celebrate" : misses > 0 ? "encourage" : "hello";

  return <RoomSheet title={glossary ? c.glossary : c.title} onClose={close} className="tricky-sheet story-explorer">
    <div lang={guideLanguage} className="tricky-body">
      <header className="sheet-heading"><h2>{glossary ? c.glossary : c.title}</h2>
        {glossary ? <CloseButton label={c.close} onClick={close} />
          : <button type="button" className="bar-link tricky-skip" onClick={close}>{WARMUP_SKIP[guideLanguage]}</button>}</header>
      <div className="tricky-guide">
        <ShyraqAvatar subscribeVoiceLevel={subscribeVoiceLevel} playing={playing} mood={mood} />
        <p role="status">{allDone ? c.finish : notice || (index === 0 && !glossary && !done.size ? WARMUP_INTRO[guideLanguage] : c.intro)}</p>
      </div>
      {/* Before the first word: what the warm-up is for, and how far along it is. */}
      {!glossary && <div className="tricky-explain">
        <p className="tricky-why"><strong>{WARMUP_WHY[guideLanguage].label}</strong> {WARMUP_WHY[guideLanguage].text}</p>
        <div className="tricky-progress">
          <span>{WARMUP_STEP[guideLanguage](index + 1, words.length)}</span>
          <span className="tricky-pips" aria-hidden="true">{words.map((w, i) =>
            <i key={w.key} data-done={done.has(i) ? "true" : undefined} data-current={i === index ? "true" : undefined} />)}</span>
        </div>
      </div>}
      <div className="tricky-card" data-done={done.has(index)} lang={language}>
        <button type="button" className="tricky-word" disabled={playing} aria-label={sayCopy[guideLanguage].tapWord(current.word)}
          onClick={() => { setNeedsTap(false); void playSlow(); }}>
          {[...current.word].map((letter, i) => stress.letters.includes(i) && plan.length > 1
            ? <span key={i} className="tricky-stress">{letter}</span> : letter)}
        </button>
        <span className="tricky-syllables" aria-label={plan.map(part => part.text).join(" ")}>
          {plan.map((part, i) => <span key={i} data-stressed={part.stressed || undefined}>{part.text}</span>)}
        </span>
        {current.practised && <small className="tricky-practised">{c.practised}</small>}
        {done.has(index) && <span className="tricky-check" aria-hidden="true"><Check size={26} strokeWidth={3} /></span>}
      </div>
      <div className="tricky-actions">
        <button type="button" className="tricky-syllables-play" disabled={playing} onClick={() => { setNeedsTap(false); void playSyllables(); }}>
          <Rows3 size={20} aria-hidden="true" />{sayCopy[guideLanguage].syllables}</button>
        <button type="button" disabled={playing} data-attention={needsTap} onClick={() => { setNeedsTap(false); void play([{ language, text: spoken }]); }}>
          <Volume2 size={18} aria-hidden="true" />{c.listen}</button>
        {canRecord
          ? <button type="button" className="tricky-say" data-stage={clip.stage} disabled={playing || clip.stage === "transcribing" || clip.stage === "requesting"}
              onClick={() => void clip.toggle()}>
              {clip.stage === "recording" ? <><Square size={16} aria-hidden="true" />{c.stop}</> : clip.stage === "transcribing" ? c.checking : <><Mic size={18} aria-hidden="true" />{c.say}</>}
            </button>
          : <button type="button" className="tricky-say" onClick={succeed}><Check size={18} aria-hidden="true" />{c.read}</button>}
      </div>
      <nav className="tricky-nav" aria-label={c.done(done.size, words.length)}>
        <button type="button" aria-label={c.prev} disabled={index === 0} onClick={() => { setIndex(index - 1); setNotice(""); setMisses(0); }}>
          <ChevronLeft size={20} aria-hidden="true" /></button>
        <span className="tricky-dots">{words.map((w, i) => <button key={w.key} type="button" aria-label={w.word}
          aria-current={i === index} data-done={done.has(i)} onClick={() => { setIndex(i); setNotice(""); setMisses(0); }} />)}</span>
        <button type="button" aria-label={c.next} disabled={index === words.length - 1} onClick={() => { setIndex(index + 1); setNotice(""); setMisses(0); }}>
          <ChevronRight size={20} aria-hidden="true" /></button>
      </nav>
      <button type="button" className="btn-primary w-full tricky-start" onClick={close}>{glossary ? c.close : c.start}</button>
    </div>
  </RoomSheet>;
}
