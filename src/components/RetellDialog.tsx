import { RoomSheet } from "./RoomControls";
import { BookserIcon } from "@/components/BookserIcon";
/**
 * RetellDialog — «Перескажи своими словами».
 * Appears after the child finishes a chunk of pages. The child speaks a
 * retelling; the reader's language model transcribes the answer before evaluation.
 */

import { useEffect, useRef, useState } from "react";
import { evaluateRetell, type RetellResult } from "@/lib/ai";
import { languageDownloadMB, type DeviceSpeech } from "@/lib/deviceSpeech";
import { useSpeechCapture } from "@/hooks/useSpeechCapture";
import { SPEECH_LANG_TAGS, type Language } from "@/lib/types";

const COPY = {
  ru: {
    model: "Загрузка языка",
    microphoneStage: "Включаю микрофон…",
    finishing: "Завершаю распознавание…",
    cancel: "Отмена",
    submit: "Проверить пересказ",
    more: "Дополнить голосом",
    type: "Написать ответ",
    browser: "Распознать через браузер",
    quiet: "Пока не слышно слов. Нажми «Рассказать» и попробуй ещё раз.",
    permission: "Разреши доступ к микрофону в настройках этого сайта.",
    modelError: "Не удалось загрузить язык. Проверь соединение и повтори попытку.",
    microphone: "Проверь, подключён ли микрофон, и попробуй снова.",
    service: "Служба распознавания браузера недоступна.",
    title: "Перескажи своими словами",
    sub: "Что произошло в этой части? Расскажи вслух.",
    start: "Рассказать",
    stop: "Готово",
    listening: "Слушаю…",
    skip: "Пропустить",
    continue: "Читать дальше",
    again: "Рассказать ещё раз",
    empty: "Нажми «Рассказать». Здесь появятся твои слова.",
    missed: "Ещё можно было упомянуть:",
    checking: "Проверяю пересказ…",
    unsupported: "Распознавание недоступно. Можно написать пересказ.",
  },
  kk: {
    model: "Тіл үлгісі жүктеліп жатыр",
    microphoneStage: "Микрофон қосылып жатыр…",
    finishing: "Соңғы сөздер танылып жатыр…",
    cancel: "Болдырмау",
    submit: "Жауапты тексеру",
    more: "Тағы айтып беру",
    type: "Жауапты жазу",
    browser: "Браузер арқылы тану",
    quiet: "Әзірге сөз естілмеді. «Айту» түймесін басып, қайта айтып көр.",
    permission: "Сайт баптауларында микрофонға рұқсат бер.",
    modelError: "Тіл үлгісі жүктелмеді. Байланысты тексеріп, қайта байқап көр.",
    microphone: "Микрофонның қосылғанын тексеріп, қайта байқап көр.",
    service: "Браузердің сөз тану қызметі қолжетімсіз.",
    title: "Өз сөзіңмен айтып бер",
    sub: "Бұл бөлімде не болды? Дауыстап айт.",
    start: "Айту",
    stop: "Дайын",
    listening: "Тыңдап тұрмын…",
    skip: "Өткізу",
    continue: "Әрі қарай оқу",
    again: "Қайта айту",
    empty: "«Айту» түймесін бас. Айтқан сөздерің осында көрінеді.",
    missed: "Мынаны да айтуға болар еді:",
    checking: "Жауабыңды тексеріп жатырмын…",
    unsupported: "Бұл браузерде сөзді тану мүмкін емес. Жауабыңды жазуға болады.",
  },
  en: {
    model: "Downloading language",
    microphoneStage: "Opening the microphone…",
    finishing: "Finishing the last words…",
    cancel: "Cancel",
    submit: "Check my retelling",
    more: "Add more by voice",
    type: "Type my answer",
    browser: "Use browser recognition",
    quiet: "No words were heard yet. Press “Start telling” and try again.",
    permission: "Allow microphone access in the settings for this site.",
    modelError: "The language could not be downloaded. Check your connection and retry.",
    microphone: "Check that your microphone is connected and try again.",
    service: "The browser speech service is unavailable.",
    title: "Retell it in your own words",
    sub: "What happened in this part? Say it out loud.",
    start: "Start telling",
    stop: "Done",
    listening: "Listening…",
    skip: "Skip",
    continue: "Keep reading",
    again: "Tell it again",
    empty: "Press “Start telling”. Your words will appear here.",
    missed: "You could also mention:",
    checking: "Checking your retelling…",
    unsupported: "Speech recognition is unavailable. You can type your answer.",
  },
} as const;

interface Props {
  device: DeviceSpeech | null;
  open: boolean;
  chunkText: string;
  language: Language;
  age: number;
  onContinue: () => void;
}

export function RetellDialog({ open, device, chunkText, language, age, onContinue }: Props) {
  const c = COPY[language] ?? COPY.ru;
  const speech = useSpeechCapture(SPEECH_LANG_TAGS[language], device);
  const [result, setResult] = useState<RetellResult | null>(null);
  const [checking, setChecking] = useState(false);

  const [written, setWritten] = useState<string | null>(null);
  const active = useRef(true);
  const submitting = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  if (!open) return null;

  const finish = async () => {
    if (submitting.current) return;
    submitting.current = true;
    try {
      const said = written === null ? await speech.finish() : written.trim();
      if (!said || !active.current) return;
      setChecking(true);
      const answer = await evaluateRetell({ chunkText, retelling: said, language, age });
      if (active.current) setResult(answer);
    } finally {
      submitting.current = false;
      if (active.current) setChecking(false);
    }
  };
  const leave = () => { active.current = false; speech.cancel(); onContinue(); };
  const retry = () => { setResult(null); setWritten(null); speech.reset(); };
  const loading = speech.stage === "model" || speech.stage === "microphone";
  const busy = checking || speech.stage === "finishing";
  const status = checking ? c.checking : speech.stage === "model" ? c.model + " (" + languageDownloadMB(language) + " MB)…"
    : speech.stage === "microphone" ? c.microphoneStage : speech.stage === "listening" ? c.listening
    : speech.stage === "finishing" ? c.finishing : "";
  const scoreColor =
    !result ? "" : result.score >= 75 ? "text-emerald-500" : result.score >= 45 ? "text-brand-500" : "text-amber-500";

  return (
    <RoomSheet title={c.title} className="guide-sheet space-y-4">
        {!result ? (
          <>
            <div className="text-center">
              <div className="text-5xl mb-2"><BookserIcon value="🗣" size={58} /></div>
              <h2 className="font-display font-extrabold text-2xl text-ink dark:text-white">{c.title}</h2>
              <p className="text-sm text-ink-soft dark:text-ink-faint mt-1">{c.sub}</p>
            </div>

            <div className="rounded-2xl bg-black/[0.03] dark:bg-white/5 p-4 min-h-[6.5rem] text-ink dark:text-white leading-relaxed">
              {written !== null ? (
                <textarea aria-label={c.type} className="w-full min-h-24 bg-transparent" value={written}
                  onChange={event => setWritten(event.target.value)} maxLength={3000} />
              ) : <p data-retell-transcript className={speech.text ? "" : "text-ink-faint text-sm"}>
                {speech.text || (speech.supported ? c.empty : c.unsupported)}
              </p>}
            </div>
            {status && <p role="status" className="text-center text-sm font-bold">{status}</p>}
            {speech.problem && written === null && <p role="alert" className="text-center text-sm">
              {speech.problem === "model" ? c.modelError : c[speech.problem]}
            </p>}
            <div className="space-y-2">
              {loading ? <button className="btn-ghost w-full" onClick={() => { speech.cancel(); speech.reset(); }}>{c.cancel}</button>
                : speech.stage === "listening" || busy || written !== null || speech.text
                ? <button className="btn-primary w-full" disabled={busy || (written !== null && !written.trim())} onClick={() => void finish()}>
                    {busy ? status : speech.stage === "listening" ? c.stop : c.submit}
                  </button>
                : speech.supported && <button className="btn-primary w-full" onClick={() => speech.start()}>
                    <BookserIcon value="🎤" size={17} line /> {c.start}
                  </button>}
              {speech.stage === "idle" && written === null && !checking && <>
                {speech.text && <button className="btn-ghost w-full" onClick={() => speech.start()}>{c.more}</button>}
                {speech.problem === "model" && speech.hasNative &&
                  <button className="btn-ghost w-full" onClick={() => speech.start(true)}>{c.browser}</button>}
                {(!speech.supported || speech.problem) &&
                  <button className="btn-ghost w-full" onClick={() => setWritten(speech.text)}>{c.type}</button>}
              </>}
              <button className="w-full text-sm font-bold text-ink-faint py-2" onClick={leave}>
                {c.skip}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="text-center">
              <div className="text-5xl mb-2"><BookserIcon value={result.score >= 75 ? "star" : result.score >= 45 ? "👏" : "💪"} size={62} /></div>
              <p className={`font-display font-extrabold text-4xl ${scoreColor}`}>{result.score}</p>
              <p className="text-ink-soft dark:text-ink-faint mt-2 leading-relaxed">{result.praise}</p>
            </div>

            {result.missed?.length > 0 && (
              <div className="rounded-2xl bg-amber-400/10 border border-amber-400/30 p-3">
                <p className="text-xs font-extrabold uppercase tracking-wide text-amber-600 mb-1">{c.missed}</p>
                <p className="text-sm text-ink dark:text-white">{result.missed.join(", ")}</p>
              </div>
            )}

            {result.tip && (
              <p className="text-sm text-ink-soft dark:text-ink-faint text-center"><BookserIcon value="💡" size={16} line /> {result.tip}</p>
            )}

            <div className="space-y-2">
              <button className="btn-primary w-full" onClick={leave}>{c.continue}</button>
              <button className="btn-ghost w-full" onClick={retry}>{c.again}</button>
            </div>
          </>
        )}
    </RoomSheet>
  );
}
