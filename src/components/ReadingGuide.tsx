import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Flame, MessageCircle, Pause, Volume2 } from "lucide-react";
import { ShyraqAvatar, type ShyraqBeat, type ShyraqMood } from "./ShyraqAvatar";
import type { SubscribeVoiceLevel } from "@/hooks/useGuideVoice";
import type { Language } from "@/lib/types";
import type { ReadingIssue } from "@/hooks/useSpeechReader";
import lines from "@/lib/guideLines.json";
import { comboHeat, type ComboStore } from "@/lib/readingCombo";

const copy = {
  ru: { ready: "Начни с выделенного слова.", active: "Читай в своём темпе.", complete: "Ты дошёл до конца страницы.",
    sounds: "Послушать слово", stop: "Остановить озвучку", pronounce: "Вот как звучит", title: "Шырақ",
    cheer: (n: number) => n >= 20 ? `${n} слов подряд без ошибки! Ты горишь ярче меня!` : n >= 10 ? `${n} слов подряд! Отлично читаешь!` : `${n} слов подряд! Так держать!`,
    streak: "серия", listening: "слушаю…", speaking: "говорю…", sleeping: "задремал… нажми «Читать»" },
  kk: { ready: "Белгіленген сөзден баста.", active: "Өз қарқыныңмен оқы.", complete: "Беттің соңына жеттің.",
    sounds: "Сөзді тыңдау", stop: "Дыбысты тоқтату", pronounce: "Тыңдап көр", title: "Шырақ",
    cheer: (n: number) => n >= 20 ? `Қатесіз ${n} сөз! Сен менен де жарқырап тұрсың!` : n >= 10 ? `Қатарынан ${n} сөз! Керемет оқисың!` : `Қатарынан ${n} сөз! Жарайсың!`,
    streak: "қатар", listening: "тыңдап тұрмын…", speaking: "айтып тұрмын…", sleeping: "қалғып кеттім… «Оқу» бас" },
  en: { ready: "Start with the highlighted word.", active: "Read at your own pace.", complete: "You reached the end of the page.",
    sounds: "Hear the word", stop: "Stop audio", pronounce: "Listen to", title: "Shyraq",
    cheer: (n: number) => n >= 20 ? `${n} words with no mistakes! You shine brighter than me!` : n >= 10 ? `${n} words in a row! Great reading!` : `${n} words in a row! Keep going!`,
    streak: "streak", listening: "listening…", speaking: "talking…", sleeping: "dozing… tap Read" },
};

const noCombo = () => 0;
const noSubscribe = () => () => {};

export function ReadingGuide({ language, listening, playing, issue, hint, message, listenWord, chat, stop, subscribeVoiceLevel, spokenWord, cheer = null, combo }: {
  language: Language; listening: boolean; playing: boolean; issue: ReadingIssue | null;
  hint: string | null; message: "idle" | "turn" | "complete" | "praise" | null;
  listenWord?: () => void; stop: () => void;
  chat?: { label: string; open: () => void };
  subscribeVoiceLevel: SubscribeVoiceLevel;
  spokenWord: { text: string; language: Language } | null;
  cheer?: number | null;
  combo?: ComboStore;
}) {
  const labels = copy[language];
  // Only the heat bucket is read, so the panel re-renders at most at 5, 10 and 20 words.
  const heat = useSyncExternalStore(combo?.subscribe ?? noSubscribe, combo ? () => comboHeat(combo.get()) : noCombo, noCombo);
  const cheering = cheer !== null && !issue && !spokenWord;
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
  const mood: ShyraqMood = spokenWord ? "hello"
    : issue ? (issue.attempts >= 2 ? "encourage" : "oops")
    : cheering ? (cheer !== null && cheer >= 20 ? "fire" : "celebrate")
    : message === "praise" ? "celebrate"
    : message === "idle" ? "look"
    : listening ? (heat >= 3 ? "fire" : "listen")
    : asleep ? "sleep" : "hello";
  const status = playing ? labels.speaking : listening ? labels.listening : asleep ? labels.sleeping : null;
  const text = cheering ? labels.cheer(cheer ?? 0) : issue ? (language === "ru" && hint ? hint : lines[language].retry) :
    message === "complete" ? labels.complete : message ? lines[language][message] :
      listening ? labels.active : labels.ready;
  return (
    <aside className="reader-guide" lang={language} aria-label={labels.title} data-speaking={playing} data-retry={!!issue && !spokenWord}
      data-heat={heat} data-cheer={cheering} data-mood={mood}>
      <ShyraqAvatar subscribeVoiceLevel={subscribeVoiceLevel} playing={playing} mood={mood} subscribeBeat={subscribeBeat} />
      <div className="reader-guide-copy">
        <strong>{labels.title}{status && !cheering && <span className="reader-guide-status" data-state={playing ? "speaking" : listening ? "listening" : "sleeping"}>{status}</span>}{cheering && <span className="reader-guide-streak"><Flame size={13} aria-hidden="true" />{cheer} {labels.streak}</span>}</strong>
        <p className={issue && !spokenWord ? "reader-live-hint" : undefined} role="status">
          {spokenWord ? <>{labels.pronounce} <b lang={spokenWord.language}>«{spokenWord.text}»</b></> : text}
        </p>
      </div>
      {(playing || (issue && listenWord)) && <button type="button" className="round-control"
        aria-label={playing ? labels.stop : labels.sounds} title={playing ? labels.stop : labels.sounds}
        onClick={playing ? stop : listenWord}>
        {playing ? <Pause size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
      </button>}
      {chat && <button type="button" className="round-control shyraq-chat-trigger"
        title={chat.label} aria-label={chat.label} onClick={chat.open}>
        <MessageCircle size={18} aria-hidden="true" />
      </button>}
    </aside>
  );
}
