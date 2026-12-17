import { useGuidePreferences } from "./GuidePreferences";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Flame, MessageCircle, Pause, Volume2 } from "lucide-react";
import { ShyraqAvatar, type ShyraqBeat, type ShyraqMood } from "./ShyraqAvatar";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import type { Language } from "@/lib/types";
import type { ReadingIssue } from "@/hooks/useSpeechReader";
import lines from "@/lib/guideLines.json";
import { comboHeat, type ComboStore } from "@/lib/readingCombo";
import { bubblePhrases, streakLine, stuckLine } from "@/lib/shyraqLines";
import { GUIDE_PANEL_COPY } from "@/lib/readerCopy";

const copy = GUIDE_PANEL_COPY;

const noCombo = () => 0;
const noSubscribe = () => () => {};

/** Everything Shyraq says, cut into short phrases with one running word index for the karaoke. */
function phraseWords(texts: { text: string; language: Language }[]) {
  let index = 0;
  return texts.flatMap(({ text, language }) => {
    const phrases = bubblePhrases(text, index);
    index += text.split(/\s+/).filter(Boolean).length;
    return phrases.map(words => ({ words, language }));
  });
}

export function ReadingGuide({ language, bookLanguage, listening, playing, issue, hint, message, listenWord, retryWord, chat, stop, subscribeVoiceLevel, spokenWord, saying = null, cheer = null, combo }: {
  language: Language; bookLanguage: Language; listening: boolean; playing: boolean; issue: ReadingIssue | null;
  hint: string | null; message: "idle" | "turn" | "complete" | "praise" | null;
  listenWord?: () => void; retryWord?: () => void; stop: () => void;
  chat?: { label: string; open: () => void };
  subscribeVoiceLevel: SubscribeVoiceLevel;
  spokenWord: { text: string; language: Language } | null;
  /** What Shyraq is saying right now: shown in his bubble, lit word by word (see ReadingPage.showSaid). */
  saying?: { phrases: { text: string; language: Language }[]; key: number } | null;
  cheer?: number | null;
  combo?: ComboStore;
}) {
  const { effects, spoken } = useGuidePreferences();
  const labels = copy[language];
  // Only the heat bucket is read, so the panel re-renders at most at 5, 10 and 20 words.
  const heat = useSyncExternalStore(combo?.subscribe ?? noSubscribe, combo ? () => comboHeat(combo.get()) : noCombo, noCombo);
  const cheering = cheer !== null && !issue && !spokenWord && !saying;
  // A beat for every verified batch (hop) and for a broken streak (flinch).
  const subscribeBeat = useMemo(() => combo ? (listener: (beat: ShyraqBeat) => void) => {
    let previous = combo.get();
    return combo.subscribe(() => {
      const value = combo.get();
      if (value > previous) listener("hit");
      else if (previous > 0 && value === 0) listener("miss");
      previous = value;
    });
  } : undefined, [combo]);
  // Shyraq dozes off when nobody reads for a while and wakes up the moment anything happens.
  const [asleep, setAsleep] = useState(false);
  useEffect(() => {
    setAsleep(false);
    if (listening || playing || issue || message === "idle") return;
    const timer = window.setTimeout(() => setAsleep(true), 30000);
    return () => clearTimeout(timer);
  }, [listening, playing, issue, message, spokenWord, cheer]);
  const mood: ShyraqMood = spokenWord || saying ? "hello"
    : issue ? (issue.attempts >= 2 ? "encourage" : "oops")
    : cheering ? (cheer !== null && cheer >= 20 ? "fire" : "celebrate")
    : message === "praise" ? "proud"
    : message === "idle" ? "look"
    : listening ? (heat >= 3 ? "fire" : "listen")
    : asleep ? "sleep" : "hello";
  const status = playing ? labels.speaking : listening ? labels.listening : asleep ? labels.sleeping : null;
  // The words on screen are the words Shyraq says (src/lib/shyraqLines.ts).
  const text = cheering ? streakLine(language, cheer ?? 0)
    : issue ? (issue.attempts >= 3 ? stuckLine(language, issue.attempts, issue.index)
      : language === "ru" && hint ? hint : lines[language].retry) :
    message === "complete" ? labels.complete : message ? lines[language][message] :
      listening ? labels.active : labels.ready;
  return (
    <aside className="reader-guide" lang={language} aria-label={labels.title} data-speaking={playing} data-retry={!!issue && !spokenWord}
      data-heat={heat} data-cheer={cheering} data-mood={mood}>
      <span className="shyraq-says-art reader-guide-art">
        <ShyraqAvatar tickleSound={effects && spoken && !listening && !issue && language} subscribeVoiceLevel={subscribeVoiceLevel} playing={playing} mood={mood} subscribeBeat={subscribeBeat} paused={listening} />
      </span>
      {/* His words sit in a speech bubble right next to him, like on the welcome screen. */}
      <div className="reader-guide-copy shyraq-says-bubble">
        <strong>{labels.title}{status && !cheering && <span className="reader-guide-status" data-state={playing ? "speaking" : listening ? "listening" : "sleeping"}>{status}</span>}{cheering && <span className="reader-guide-streak"><Flame size={13} aria-hidden="true" />{cheer} {labels.streak}</span>}</strong>
        {saying ? <p key={saying.key} className="guide-karaoke" aria-live="off">
          {phraseWords(saying.phrases).map((phrase, order) => <span key={order} className="guide-phrase" lang={phrase.language} data-on={order === 0 ? "" : undefined}>
            {phrase.words.map(({ word, index }) => <span key={index} data-k={index}>{word} </span>)}
          </span>)}
        </p> : <p className={issue && !spokenWord ? "reader-live-hint" : undefined} role="status">
          {spokenWord ? <>{labels.pronounce} <b lang={spokenWord.language}>«{spokenWord.text}»</b></> :
            issue && retryWord && !playing ? <button type="button" className="reader-retry-word" onClick={retryWord}>
              {labels.retryWord} <b lang={bookLanguage}>«{issue.word}»</b>
            </button> : text}
        </p>}
      </div>
      {(playing || (issue && listenWord) || chat) && <div className="reader-guide-tools">
        {(playing || (issue && listenWord)) && <button type="button" className="round-control"
          aria-label={playing ? labels.stop : labels.sounds} title={playing ? labels.stop : labels.sounds}
          onClick={playing ? stop : listenWord}>
          {playing ? <Pause size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
        </button>}
        {chat && <button type="button" className="round-control shyraq-chat-trigger"
          title={chat.label} aria-label={chat.label} onClick={chat.open}>
          <MessageCircle size={18} aria-hidden="true" />
        </button>}
      </div>}
    </aside>
  );
}
