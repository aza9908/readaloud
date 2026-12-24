import { materials } from "@/lib/publicReading";
import { skillsCopy } from "@/lib/literacy";
import { RoomSheet } from "./RoomControls";
import { BookserIcon } from "@/components/BookserIcon";
/**
 * RetellDialog — «Перескажи своими словами».
 * Appears after the child finishes a chunk of pages, and at the end of a book before Shyraq's
 * questions. The child speaks a retelling; it is transcribed, then checked by meaning
 * (src/lib/retell.ts, on device).
 * The result card shows stars, the story points the child told, one point to remember,
 * and Shyraq says the feedback aloud.
 */

import { useEffect, useRef, useState } from "react";
import { Check, Lightbulb, Star } from "lucide-react";
import { evaluateRetelling, retellStars, type RetellGrade } from "@/lib/retell";
import type { GuideAudio, SubscribeVoiceLevel, VoiceOutcome } from "@/hooks/useGuideVoice";
import { ShyraqAvatar } from "./ShyraqAvatar";
import { RECORDING_COPY } from "@/lib/readerCopy";
import { retellFeedback } from "../../server/retellGrade.mjs";
import { hasBundledSpeech, languageDownloadMB, type DeviceSpeech } from "@/lib/deviceSpeech";
import { useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import { useSpeechCapture, type SpeechEngine } from "@/hooks/useSpeechCapture";
import { SPEECH_LANG_TAGS, type Language } from "@/lib/types";
import { PHRASE_SECONDS, SPEECH_SERVICE_ENABLED, transcribePhrase } from "@/lib/speechService";

const COPY = {
  ru: {
    localModel: "Готовим микрофон…", localError: "Не удалось запустить распознавание. Попробуй ещё раз.",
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
    subBook: "Что случилось в книге? Расскажи вслух.",
    checking: "Bookser слушает твой рассказ…",
    great: "Отличный пересказ!",
    good: "Хороший пересказ!",
    begun: "Хорошее начало!",
    told: "Есть в рассказе",
    remember: "Вспомни ещё",
    questions: "Вопросы от Bookser",
    stars: "{n} из 3 звёзд",
    unsupported: "Распознавание недоступно. Можно написать пересказ.",
  },
  kk: {
    localModel: "Микрофон дайындалуда…", localError: "Дауысты тану іске қосылмады. Қайталап көр.",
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
    subBook: "Кітапта не болды? Дауыстап айт.",
    checking: "Bookser әңгімеңді тыңдап жатыр…",
    great: "Керемет әңгіме!",
    good: "Жақсы әңгіме!",
    begun: "Жақсы бастама!",
    told: "Әңгімеңде бар",
    remember: "Тағы есіңе түсір",
    questions: "Bookser-дің сұрақтары",
    stars: "3 жұлдыздың {n}",
    unsupported: "Бұл браузерде сөзді тану мүмкін емес. Жауабыңды жазуға болады.",
  },
  en: {
    localModel: "Getting ready to listen…", localError: "Speech recognition could not start. Please try again.",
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
    subBook: "What happened in the book? Say it out loud.",
    checking: "Bookser is listening to your story…",
    great: "Great retelling!",
    good: "Good retelling!",
    begun: "Good start!",
    told: "In your story",
    remember: "Try to remember",
    questions: "Questions from Bookser",
    stars: "{n} of 3 stars",
    unsupported: "Speech recognition is unavailable. You can type your answer.",
  },
} as const;

interface Props {
  device: DeviceSpeech | null;
  engine: SpeechEngine | "server";
  open: boolean;
  chunkText: string;
  language: Language;
  guideLanguage: Language;
  playing: boolean;
  subscribeVoiceLevel: SubscribeVoiceLevel;
  /** automatic: a line the child did not tap for; it waits for the current line instead of cutting it. */
  play: (parts: GuideAudio[], options?: { automatic?: boolean }) => Promise<VoiceOutcome>;
  stopAudio: () => void;
  voiceProfile?: string;
  /** Shyraq can speak here (the speech service is on), even where the device cannot record clips. */
  speak?: boolean;
  /** "chunk": a few pages in the middle of a book; "book": the whole book, Shyraq's questions follow. */
  reflect?: "reason" | "predict";
  mode?: "chunk" | "book";
  title?: string;
  age?: number;
  /** Every graded retelling, so the reading session can keep the last score for the parent. */
  onGraded?: (grade: RetellGrade) => void;
  /** Leave the retelling: back to reading ("chunk") or on to the questions ("book"). */
  onContinue: () => void;
}

export function RetellDialog({ open, device, engine, chunkText, language, guideLanguage, playing, subscribeVoiceLevel, play, stopAudio, voiceProfile,
  reflect, speak = false, mode = "chunk", title = "", age = 7, onGraded, onContinue }: Props) {
  const c = COPY[guideLanguage];
  const reflection = skillsCopy[guideLanguage];
  const kazakh = language === "kk";
  const speech = useSpeechCapture(SPEECH_LANG_TAGS[language], device, engine === "server" ? "browser" : engine);
  const serverVoice = kazakh || (!!voiceProfile && (engine === "server" || !speech.supported || speech.problem === "model" || speech.problem === "service"));
  const [feedback, setFeedback] = useState("");
  const [grade, setGrade] = useState<RetellGrade | null>(null);
  const [checking, setChecking] = useState(false);

  const [submitted, setSubmitted] = useState("");
  const [written, setWritten] = useState<string | null>(null);
  const [heard, setHeard] = useState("");
  const [voiceError, setVoiceError] = useState("");
  const clip = useRecordedPhrase(open && serverVoice && !!voiceProfile && written === null && !feedback && !checking,
    voiceProfile ?? "", chunkText, PHRASE_SECONDS,
    (segment, signal) => transcribePhrase(language, segment, signal),
    text => {
      if (text) setHeard(current => [current, text].filter(Boolean).join(" ").slice(0, 3000));
      else setVoiceError(c.quiet);
    }, (_message, problem) => setVoiceError(RECORDING_COPY[guideLanguage][problem]));
  const active = useRef(true);
  const submitting = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { if(open) materials.warm(language,chunkText); }, [open,language,chunkText]);
  if (!open) return null;

  const finish = async () => {
    if (submitting.current) return;
    submitting.current = true;
    try {
      const said = written === null ? serverVoice ? draft : await speech.finish() : written.trim();
      if (!said || !active.current || document.hidden) return;
      setSubmitted(said);
      // Checked by meaning: which story points the child told, which one to remember.
      setChecking(true);
      const result = await evaluateRetelling({ language, age, title, text: chunkText, retelling: said });
      if (!active.current) return;
      setChecking(false);
      // Keep assessment in the book language. Quote missed passages below, apart from
      // the spoken feedback, so Shyraq never reads them with the wrong voice.
      const reply = language === guideLanguage ? result.feedback : retellFeedback(guideLanguage, result.score, []);
      setGrade(result);
      setFeedback(reply);
      onGraded?.(result);
      if (voiceProfile || speak) void play([{ language: guideLanguage, text: reply }], { automatic: true });
    } finally {
      submitting.current = false;
    }
  };
  const leave = () => { active.current = false; speech.cancel(); clip.cancel(); stopAudio(); onContinue(); };
  const retry = () => { stopAudio(); setFeedback(""); setGrade(null); setWritten(null); setHeard(""); setVoiceError(""); speech.reset(); };
  const addVoice = () => { setVoiceError(""); void clip.toggle(); };
  const loading = speech.stage === "model" || speech.stage === "microphone";
  const busy = speech.stage === "finishing";
  const draft = serverVoice ? [speech.text, heard].filter(Boolean).join(" ") : speech.text;
  const supported = serverVoice ? !!voiceProfile : speech.supported;
  const status = serverVoice ? (clip.stage === "requesting" ? c.microphoneStage
    : clip.stage === "recording" ? c.listening : clip.stage === "transcribing" ? c.finishing : "")
    : speech.stage === "model" ? hasBundledSpeech ? c.localModel : c.model + " (" + (speech.downloadMB ?? languageDownloadMB(language)) + " MB)…"
    : speech.stage === "microphone" ? c.microphoneStage : speech.stage === "listening" ? speech.waiting ? (speech.heardInput ? c.unclear : c.waiting) : speech.heardInput ? c.hearing : c.listening
    : speech.stage === "finishing" ? c.finishing : "";

  return (
    <RoomSheet title={c.title} className="guide-sheet shyraq-dialog space-y-4">
        {checking ? (
          <div className="text-center py-6" role="status">
            <ShyraqAvatar mood="think" playing={playing} subscribeVoiceLevel={subscribeVoiceLevel} />
            <p className="font-display font-extrabold text-xl mt-2">{c.checking}</p>
          </div>
        ) : !feedback ? (
          <>
            <div className="text-center">
              <ShyraqAvatar playing={playing} subscribeVoiceLevel={subscribeVoiceLevel}
                mood={clip.stage === "recording" || speech.stage === "listening" ? "listen" : busy || clip.stage === "transcribing" ? "think" : "hello"} />
              {reflect && <aside className="reading-clue" lang={guideLanguage}>
                <small>{reflection.think}</small>
                <blockquote lang={language}>{chunkText.trim().split(/\n+/u).pop()?.split(/(?<=[.!?…])\s+/u).slice(-1)[0]}</blockquote>
                <p>{reflection[reflect === "reason" && age < 8 ? "younger" : reflect]}</p>
              </aside>}
              <h2 className="font-display font-extrabold text-2xl text-ink dark:text-white">{c.title}</h2>
              <p className="text-sm text-ink-soft dark:text-ink-faint mt-1">{mode === "book" ? c.subBook : c.sub}</p>
            </div>

            <div className="rounded-2xl bg-black/[0.03] dark:bg-white/5 p-4 min-h-[6.5rem] text-ink dark:text-white leading-relaxed">
              {written !== null ? (
                <textarea lang={language} aria-label={c.type} className="w-full min-h-24 bg-transparent" value={written}
                  onChange={event => setWritten(event.target.value)} maxLength={3000} />
              ) : <p data-retell-transcript lang={draft ? language : guideLanguage} className={draft ? "" : "text-ink-faint text-sm"}>
                {draft || (supported ? c.empty : c.unsupported)}
              </p>}
            </div>
            {status && <p role="status" className="text-center text-sm font-bold">{status}</p>}
            {voiceError && written === null && <p role="alert" className="text-center text-sm">{voiceError}</p>}
            {speech.problem && written === null && <p role="alert" className="text-center text-sm">
              {speech.problem === "model" ? (hasBundledSpeech ? c.localError : c.modelError) : c[speech.problem]}
            </p>}
            <div className="retell-actions">
              {serverVoice ? <>
                {written === null && supported && clip.stage !== "transcribing" && <button className="btn-primary w-full" disabled={clip.stage === "requesting"} onClick={addVoice}>
                  {clip.stage === "recording" ? c.stop : clip.stage === "requesting" ? c.microphoneStage : draft ? c.more : c.start}
                </button>}
                {clip.stage !== "idle" && <button className="btn-ghost w-full" onClick={clip.cancel}>{c.cancel}</button>}
                {clip.stage === "idle" && (written !== null || draft) && <button className={written === null ? "btn-ghost w-full" : "btn-primary w-full"}
                  disabled={written !== null && !written.trim()} onClick={() => void finish()}>{SPEECH_SERVICE_ENABLED ? c.accept : c.submit}</button>}
                {clip.stage === "idle" && written === null && <button className="btn-ghost w-full" onClick={() => setWritten(draft)}>{c.type}</button>}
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
              {speech.stage === "idle" && written === null && <>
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
            <div className="text-center retell-result">
              <ShyraqAvatar mood={grade && grade.score < 40 ? "encourage" : "celebrate"} playing={playing} subscribeVoiceLevel={subscribeVoiceLevel} />
              <p className="font-display font-extrabold text-2xl">
                {!grade ? c.accepted : grade.score >= 75 ? c.great : grade.score >= 40 ? c.good : grade.score >= 15 ? c.begun : c.accepted}
              </p>
              {grade && <div className="retell-stars" role="img" aria-label={c.stars.replace("{n}", String(retellStars(grade.score)))}>
                {[1, 2, 3].map(n => <Star key={n} size={34} strokeWidth={2.4} aria-hidden="true" data-on={n <= retellStars(grade.score) || undefined} />)}
              </div>}
              <p className="shyraq-reply mt-2" lang={guideLanguage}>{feedback}</p>
            </div>

            {grade && grade.covered.length > 0 && <section className="retell-points" data-tone="good" lang={language}>
              <h3 lang={guideLanguage}>{c.told}</h3>
              <ul>{grade.covered.slice(0, 4).map(point => <li key={point}><Check size={18} strokeWidth={3} aria-hidden="true" />{point}</li>)}</ul>
            </section>}
            {grade && grade.missed.length > 0 && <section className="retell-points" data-tone="hint" lang={language}>
              <h3 lang={guideLanguage}>{c.remember}</h3>
              <ul><li><Lightbulb size={18} strokeWidth={2.4} aria-hidden="true" />{grade.missed[0]}</li></ul>
            </section>}

            <div className="retell-words">
              <h3>{c.yourWords}</h3>
              <p lang={language}>{submitted}</p>
            </div>

            <div className="space-y-2">
              <button className="btn-primary w-full" onClick={leave}>{mode === "book" ? c.questions : c.continue}</button>
              <button className="btn-ghost w-full" onClick={retry}>{c.again}</button>
            </div>
          </>
        )}
    </RoomSheet>
  );
}
