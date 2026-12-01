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
import { useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import { useSpeechCapture, type SpeechEngine } from "@/hooks/useSpeechCapture";
import { SPEECH_LANG_TAGS, type Language } from "@/lib/types";
import { PHRASE_SECONDS, SPEECH_SERVICE_ENABLED, transcribePhrase } from "@/lib/speechService";

const COPY = {
  ru: {
    model: "Загрузка языка",
    microphoneStage: "Включаю микрофон…",
    activation: "Микрофону нужно ещё одно нажатие. Нажми кнопку записи, чтобы начать.",
    finishing: "Завершаю распознавание…",
    cancel: "Отмена",
    submit: "Проверить пересказ",
    accept: "Завершить пересказ",
    more: "Дополнить голосом",
    type: "Написать ответ",
    browser: "Распознать через браузер",
    device: "Распознать на устройстве",
    hearing: "Слышу голос…",
    waiting: "Пока нет слов. Проверь выбранный микрофон или попробуй другой способ.",
    accepted: "Пересказ принят",
    yourWords: "Твои слова",
    tail: "Последние слова могли потеряться. Проверь текст или дополни его голосом.",
    unclear: "Голос слышен. Слова пока не разобраны.",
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
    activation: "Микрофонды қосу үшін жазу түймесін тағы бір рет бас.",
    finishing: "Соңғы сөздер танылып жатыр…",
    cancel: "Болдырмау",
    submit: "Жауапты тексеру",
    accept: "Жауапты аяқтау",
    more: "Тағы айтып беру",
    type: "Жауапты жазу",
    browser: "Браузер арқылы тану",
    device: "Құрылғыда тану",
    hearing: "Даусың естіліп тұр…",
    waiting: "Әзірге сөз танылмады. Микрофонды тексер немесе басқа тәсілді таңда.",
    accepted: "Жауабың қабылданды",
    yourWords: "Сенің сөздерің",
    tail: "Соңғы сөздер толық танылмауы мүмкін. Мәтінді тексер немесе дауыспен толықтыр.",
    unclear: "Даусың естіліп тұр. Сөздер әзірге танылмады.",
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
    empty: "«Айту» түймесін бас. Жауабыңды бірнеше қысқа бөлікпен айта аласың.",
    missed: "Мынаны да айтуға болар еді:",
    checking: "Жауабыңды тексеріп жатырмын…",
    unsupported: "Бұл браузерде сөзді тану мүмкін емес. Жауабыңды жазуға болады.",
  },
  en: {
    model: "Downloading language",
    microphoneStage: "Opening the microphone…",
    activation: "Tap the recording button once more to turn on the microphone.",
    finishing: "Finishing the last words…",
    cancel: "Cancel",
    submit: "Check my retelling",
    accept: "Finish retelling",
    more: "Add more by voice",
    type: "Type my answer",
    browser: "Use browser recognition",
    device: "Recognize on this device",
    hearing: "I can hear your voice…",
    waiting: "No words yet. Check the selected microphone or try the other method.",
    accepted: "Retelling received",
    yourWords: "Your words",
    tail: "The last words may be missing. Check the text or add to it by voice.",
    unclear: "I can hear your voice. No words have been recognized yet.",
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
  engine: SpeechEngine | "server";
  open: boolean;
  chunkText: string;
  language: Language;
  age: number;
  voiceProfile?: string;
  onContinue: () => void;
}

export function RetellDialog({ open, device, engine, chunkText, language, age, voiceProfile, onContinue }: Props) {
  const c = COPY[language] ?? COPY.ru;
  const kazakh = language === "kk";
  const speech = useSpeechCapture(SPEECH_LANG_TAGS[language], device, engine === "server" ? "browser" : engine);
  const serverVoice = kazakh || (!!voiceProfile && (engine === "server" || !speech.supported || speech.problem === "model" || speech.problem === "service"));
  const [result, setResult] = useState<RetellResult | null>(null);
  const [checking, setChecking] = useState(false);

  const [submitted, setSubmitted] = useState("");
  const [written, setWritten] = useState<string | null>(null);
  const [heard, setHeard] = useState("");
  const [voiceError, setVoiceError] = useState("");
  const clip = useRecordedPhrase(open && serverVoice && !!voiceProfile && written === null && !result && !checking,
    voiceProfile ?? "", chunkText, PHRASE_SECONDS,
    (segment, signal) => transcribePhrase(language, segment, signal),
    text => {
      if (text) setHeard(current => [current, text].filter(Boolean).join(" ").slice(0, 3000));
      else setVoiceError(c.quiet);
    }, setVoiceError);
  const active = useRef(true);
  const submitting = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  if (!open) return null;

  const finish = async () => {
    if (submitting.current) return;
    submitting.current = true;
    try {
      const said = written === null ? serverVoice ? draft : await speech.finish() : written.trim();
      if (!said || !active.current || document.hidden) return;
      setSubmitted(said);
      if (SPEECH_SERVICE_ENABLED) {
        setResult({ offline: true });
        return;
      }
      setChecking(true);
      const answer = await evaluateRetell({ chunkText, retelling: said, language, age });
      if (active.current) setResult(answer);
    } finally {
      submitting.current = false;
      if (active.current) setChecking(false);
    }
  };
  const leave = () => { active.current = false; speech.cancel(); clip.cancel(); onContinue(); };
  const retry = () => { setResult(null); setWritten(null); setHeard(""); setVoiceError(""); speech.reset(); };
  const addVoice = () => { setVoiceError(""); void clip.toggle(); };
  const loading = speech.stage === "model" || speech.stage === "microphone";
  const busy = checking || speech.stage === "finishing";
  const draft = serverVoice ? [speech.text, heard].filter(Boolean).join(" ") : speech.text;
  const supported = serverVoice ? !!voiceProfile : speech.supported;
  const status = checking ? c.checking : serverVoice ? (clip.stage === "requesting" ? c.microphoneStage
    : clip.stage === "recording" ? c.listening : clip.stage === "transcribing" ? c.finishing : "")
    : speech.stage === "model" ? c.model + " (" + (speech.downloadMB ?? languageDownloadMB(language)) + " MB)…"
    : speech.stage === "microphone" ? c.microphoneStage : speech.stage === "listening" ? speech.waiting ? (speech.heardInput ? c.unclear : c.waiting) : speech.heardInput ? c.hearing : c.listening
    : speech.stage === "finishing" ? c.finishing : "";
  const scoreColor =
    !result || result.offline ? "" : result.score >= 75 ? "text-emerald-500" : result.score >= 45 ? "text-brand-500" : "text-amber-500";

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
              ) : <p data-retell-transcript className={draft ? "" : "text-ink-faint text-sm"}>
                {draft || (supported ? c.empty : kazakh ? "Жауабыңды жазып бере аласың." : c.unsupported)}
              </p>}
            </div>
            {status && <p role="status" className="text-center text-sm font-bold">{status}</p>}
            {voiceError && written === null && <p role="alert" className="text-center text-sm">{voiceError}</p>}
            {speech.problem && written === null && <p role="alert" className="text-center text-sm">
              {speech.problem === "model" ? c.modelError : c[speech.problem]}
            </p>}
            <div className="space-y-2">
              {serverVoice ? <>
                {written === null && supported && !checking && clip.stage !== "transcribing" && <button className="btn-primary w-full" disabled={clip.stage === "requesting"} onClick={addVoice}>
                  {clip.stage === "recording" ? c.stop : clip.stage === "requesting" ? c.microphoneStage : draft ? c.more : c.start}
                </button>}
                {clip.stage !== "idle" && <button className="btn-ghost w-full" onClick={clip.cancel}>{c.cancel}</button>}
                {clip.stage === "idle" && (written !== null || draft) && <button className={written === null ? "btn-ghost w-full" : "btn-primary w-full"}
                  disabled={checking || (written !== null && !written.trim())} onClick={() => void finish()}>{SPEECH_SERVICE_ENABLED ? c.accept : c.submit}</button>}
                {clip.stage === "idle" && written === null && !checking && <button className="btn-ghost w-full" onClick={() => setWritten(draft)}>{c.type}</button>}
              </> : <>
              {loading ? <button className="btn-ghost w-full" onClick={speech.pause}>{c.cancel}</button>
                : speech.stage === "listening" || busy || written !== null || speech.text
                ? <button className="btn-primary w-full" disabled={busy || (written !== null && !written.trim())} onClick={() => void finish()}>
                    {busy ? status : speech.stage === "listening" ? c.stop : SPEECH_SERVICE_ENABLED ? c.accept : c.submit}
                  </button>
                : speech.supported && <button className="btn-primary w-full" onClick={() => speech.start()}>
                    <BookserIcon value="🎤" size={17} line /> {c.start}
                  </button>}
              {written === null && !busy && (speech.stage === "listening" || speech.problem || loading) &&
                (speech.engine === "browser" ? device : speech.hasNative) &&
                <button className="btn-ghost w-full" onClick={() => speech.start(speech.engine === "browser" ? "device" : "browser")}>
                  {speech.engine === "browser" ? c.device : c.browser}
                </button>}
              {speech.stage === "idle" && written === null && !checking && <>
                {speech.text && <button className="btn-ghost w-full" onClick={() => speech.start()}>{c.more}</button>}
              </>}
              {written === null && !busy && <button className="btn-ghost w-full" onClick={() => {
                speech.pause(); setWritten(speech.text);
              }}>{c.type}</button>}
              </>}
              <button className="w-full text-sm font-bold text-ink-faint py-2" onClick={leave}>
                {c.skip}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="text-center">
              <div className="text-5xl mb-2"><BookserIcon value={result.offline ? "✅" : result.score >= 75 ? "star" : result.score >= 45 ? "👏" : "💪"} size={62} /></div>
              <p className={`font-display font-extrabold ${result.offline ? "text-2xl" : "text-4xl " + scoreColor}`}>{result.offline ? c.accepted : result.score}</p>
              {!result.offline && <p className="text-ink-soft dark:text-ink-faint mt-2 leading-relaxed">{result.praise}</p>}
              <p className="mt-3 text-sm font-bold">{c.yourWords}</p>
              <p className="mt-1 text-ink-soft dark:text-ink-faint" lang={language}>{submitted}</p>
            </div>

            {!result.offline && result.missed?.length > 0 && (
              <div className="rounded-2xl bg-amber-400/10 border border-amber-400/30 p-3">
                <p className="text-xs font-extrabold uppercase tracking-wide text-amber-600 mb-1">{c.missed}</p>
                <p className="text-sm text-ink dark:text-white">{result.missed.join(", ")}</p>
              </div>
            )}

            {!result.offline && result.tip && (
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
