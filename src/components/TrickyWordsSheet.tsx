import { PracticeLine } from "./PracticeLine";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Mic, Rows3, Square, Volume2 } from "lucide-react";
import { useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import type { GuideAudio, SubscribeVoiceLevel, VoiceOutcome } from "@/hooks/useGuideVoice";
import type { Language } from "@/lib/types";
import { transcribePhrase } from "@/lib/speechService";
import { hearWord, type TrickyWord } from "@/lib/trickyWords";
import { coachLine, stuckLine, WARMUP_INTRO, WARMUP_SKIP, WARMUP_STEP, WARMUP_WHY, YOUR_TURN } from "@/lib/shyraqLines";
import { explainWarmupOnce } from "@/lib/firstRun";
import { maskProfanity } from "../../server/profanity.mjs";
import { practiceGroups, practicePronunciation } from "@/lib/practicePronunciation";
import { modelWord } from "@/lib/kazakhPracticeAudio";
import { CloseButton, RoomSheet } from "./RoomControls";
import { ShyraqAvatar, type ShyraqMood } from "./ShyraqAvatar";
import { WARMUP_COPY as copy } from "@/lib/warmupCopy";
import { RECORDING_COPY } from "@/lib/readerCopy";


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
export function TrickyWordsSheet({ language, guideLanguage, bookStress, words, canRecord, profileId, playing, subscribeVoiceLevel, play, close, glossary = false, autoSpeak = true }: {
  language: Language;
  guideLanguage: Language;
  bookStress?: ReadonlyMap<string, number>;
  words: TrickyWord[];
  canRecord: boolean;
  profileId: string;
  playing: boolean;
  subscribeVoiceLevel: SubscribeVoiceLevel;
  /** automatic: a line the child did not tap for; it waits for the current line instead of cutting it. */
  play: (parts: GuideAudio[], options?: { automatic?: boolean }) => Promise<VoiceOutcome>;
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
  const { stress, spoken, plan, voiceSyllables } = practicePronunciation(current?.word ?? "", language, bookStress);
  const playSlow = () => play([{ language, text: spoken, slow: true }]);
  const playSyllables = () => play([{ language, text: spoken, slow: true, syllables: voiceSyllables }]);
  const allDone = done.size === words.length && words.length > 0;
  const [needsTap, setNeedsTap] = useState(false);
  const introduced = useRef(false);

  // Shyraq leads: he introduces the warm-up, then says every word as it comes up.
  useEffect(() => {
    if (!current) return;
    if (!autoSpeak) { setNeedsTap(true); return; }
    const parts: GuideAudio[] = [];
    if (!glossary && !introduced.current && explainWarmupOnce()) parts.push(coachLine(guideLanguage, WARMUP_INTRO[guideLanguage], "welcome"));
    introduced.current = true;
    // Model the original Azhar recording before offering the deliberate slow replay.
    parts.push(modelWord(language, spoken), coachLine(guideLanguage, YOUR_TURN[guideLanguage], "prompt"));
    let cancelled = false;
    // Automatic: the next word waits for whatever Shyraq is still saying instead of cutting it.
    void play(parts, { automatic: true }).then(outcome => { if (!cancelled && outcome === "unavailable") setNeedsTap(true); });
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
        void play([coachLine(guideLanguage, c.silent, "retry")]);
        return;
      }
      const attempts = misses + 1;
      setMisses(attempts);
      const said = maskProfanity(transcript).replace(/\[unk\]|\*{3}/gu, " ").replace(/\s+/gu, " ").trim().split(" ").slice(0, 3).join(" ");
      const line = stuckLine(guideLanguage, attempts + 1, index);
      setNotice(said && attempts === 1 ? c.heard(said) + " " + line : line);
      void play([coachLine(guideLanguage, line, "retry"), { language, text: spoken, slow: true }]);
    },
    (_message, problem) => setNotice(RECORDING_COPY[guideLanguage][problem]), { endSilence: END_SILENCE });

  if (!current) return null;
  const groups = practiceGroups(current.word, plan);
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
        <button type="button" className="tricky-word" aria-label={sayCopy[guideLanguage].tapWord(current.word)}
          onClick={() => { setNeedsTap(false); void playSlow(); }}>
          <PracticeLine word={current.word}>
            {groups.map(group => <span key={group.start} className="tricky-unit">
              {[...group.text].map((letter, i) => stress.letters.includes(group.start + i) && plan.length > 1
                ? <span key={i} className="tricky-stress">{letter}</span> : letter)}
              {group.hyphen && <span className="word-hyphen">{group.hyphen}</span>}
            </span>)}
          </PracticeLine>
        </button>
        <span className="tricky-syllables" aria-label={plan.map(part => part.text).join(" ")}>
          <PracticeLine word={current.word}>
            {groups.map(group => <span key={group.start} className="tricky-group">
              {group.tiles.map((part, i) => <span key={i} className="tricky-tile" data-stressed={part.stressed || undefined}>{part.text}</span>)}
              {group.hyphen && <span className="word-hyphen" aria-hidden="true">{group.hyphen}</span>}
            </span>)}
          </PracticeLine>
        </span>
        {current.practised && <small className="tricky-practised" lang={guideLanguage}>{c.practised}</small>}
        {done.has(index) && <span className="tricky-check" aria-hidden="true"><Check size={26} strokeWidth={3} /></span>}
      </div>
      <div className="tricky-actions">
        <button type="button" className="tricky-syllables-play" onClick={() => { setNeedsTap(false); void playSyllables(); }}>
          <Rows3 size={20} aria-hidden="true" />{sayCopy[guideLanguage].syllables}</button>
        <button type="button" data-attention={needsTap} onClick={() => { setNeedsTap(false); void play([{ language, text: spoken }]); }}>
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
        <span className="tricky-dots" lang={language}>{words.map((w, i) => <button key={w.key} type="button" aria-label={w.word}
          aria-current={i === index} data-done={done.has(i)} onClick={() => { setIndex(i); setNotice(""); setMisses(0); }} />)}</span>
        <button type="button" aria-label={c.next} disabled={index === words.length - 1} onClick={() => { setIndex(index + 1); setNotice(""); setMisses(0); }}>
          <ChevronRight size={20} aria-hidden="true" /></button>
      </nav>
      <button type="button" className="btn-primary w-full tricky-start" onClick={close}>{glossary ? c.close : c.start}</button>
    </div>
  </RoomSheet>;
}
