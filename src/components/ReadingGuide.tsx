import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Flame, MessageCircle, Pause, Volume2 } from "lucide-react";
import { ShyraqAvatar, type ShyraqBeat, type ShyraqMood } from "./ShyraqAvatar";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import type { Language } from "@/lib/types";
import type { ReadingIssue } from "@/hooks/useSpeechReader";
import lines from "@/lib/guideLines.json";
import { comboHeat, type ComboStore } from "@/lib/readingCombo";
import { bubblePhrases, streakLine, stuckLine } from "@/lib/shyraqLines";

const copy = {
  ru: { ready: "Начни с выделенного слова.", active: "Читай в своём темпе.", complete: "Ты дошёл до конца страницы.",
    sounds: "Послушать слово", stop: "Остановить озвучку", pronounce: "Вот как звучит", title: "Шырақ",
    streak: "серия", listening: "слушаю…", speaking: "говорю…", sleeping: "задремал… нажми «Читать»" },
  kk: { ready: "Белгіленген сөзден баста.", active: "Өз қарқыныңмен оқы.", complete: "Беттің соңына жеттің.",
    sounds: "Сөзді тыңдау", stop: "Дыбысты тоқтату", pronounce: "Тыңдап көр", title: "Шырақ",
    streak: "қатар", listening: "тыңдап тұрмын…", speaking: "айтып тұрмын…", sleeping: "қалғып кеттім… «Оқу» бас" },
  en: { ready: "Start with the highlighted word.", active: "Read at your own pace.", complete: "You reached the end of the page.",
    sounds: "Hear the word", stop: "Stop audio", pronounce: "Listen to", title: "Shyraq",
    streak: "streak", listening: "listening…", speaking: "talking…", sleeping: "dozing… tap Read" },
};

const noCombo = () => 0;
const noSubscribe = () => () => {};

/** Everything Shyraq says, cut into short phrases with one running word index for the karaoke. */
function phraseWords(texts: string[]) {
  let index = 0;
  return texts.flatMap(text => {
    const phrases = bubblePhrases(text, index);
    index += text.split(/\s+/).filter(Boolean).length;
    return phrases;
  });
}

export function ReadingGuide({ language, listening, playing, issue, hint, message, listenWord, chat, stop, subscribeVoiceLevel, spokenWord, saying = null, cheer = null, combo }: {
  language: Language; listening: boolean; playing: boolean; issue: ReadingIssue | null;
  hint: string | null; message: "idle" | "turn" | "complete" | "praise" | null;
  listenWord?: () => void; stop: () => void;
  chat?: { label: string; open: () => void };
  subscribeVoiceLevel: SubscribeVoiceLevel;
  spokenWord: { text: string; language: Language } | null;
  /** What Shyraq is saying right now: shown in his bubble, lit word by word (see ReadingPage.showSaid). */
  saying?: { phrases: string[]; language: Language; key: number } | null;
  cheer?: number | null;
  combo?: ComboStore;
}) {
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
    : message === "praise" ? "celebrate"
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
        <ShyraqAvatar subscribeVoiceLevel={subscribeVoiceLevel} playing={playing} mood={mood} subscribeBeat={subscribeBeat} />
      </span>
      {/* His words sit in a speech bubble right next to him, like on the welcome screen. */}
      <div className="reader-guide-copy shyraq-says-bubble">
        <strong>{labels.title}{status && !cheering && <span className="reader-guide-status" data-state={playing ? "speaking" : listening ? "listening" : "sleeping"}>{status}</span>}{cheering && <span className="reader-guide-streak"><Flame size={13} aria-hidden="true" />{cheer} {labels.streak}</span>}</strong>
        {saying ? <p key={saying.key} className="guide-karaoke" aria-live="off" lang={saying.language}>
          {phraseWords(saying.phrases).map((phrase, order) => <span key={order} className="guide-phrase" data-on={order === 0 ? "" : undefined}>
            {phrase.map(({ word, index }) => <span key={index} data-k={index}>{word} </span>)}
          </span>)}
        </p> : <p className={issue && !spokenWord ? "reader-live-hint" : undefined} role="status">
          {spokenWord ? <>{labels.pronounce} <b lang={spokenWord.language}>«{spokenWord.text}»</b></> : text}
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
