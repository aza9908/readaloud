import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, Check, Lightbulb, Mic, Square, Star } from "lucide-react";
import { RoomSheet } from "./RoomControls";
import { ShyraqAvatar } from "./ShyraqAvatar";
import type { GuideAudio, SubscribeVoiceLevel, VoiceOutcome } from "@/hooks/useGuideVoice";
import { useRecordedPhrase } from "@/hooks/useRecordedPhrase";
import { useSpeechCapture, type SpeechEngine } from "@/hooks/useSpeechCapture";
import type { DeviceSpeech } from "@/lib/deviceSpeech";
import { checkStoryAnswer, storyQuestions, type AnswerCheck, type StoryQuestion } from "@/lib/retell";
import { PHRASE_SECONDS, transcribePhrase } from "@/lib/speechService";
import { SPEECH_LANG_TAGS, type Language } from "@/lib/types";
import { RECORDING_COPY } from "@/lib/readerCopy";
import { answerFeedback, checkAnswer, localQuestions, QUESTIONS } from "../../server/retellGrade.mjs";

/**
 * ShyraqQuestions — «Вопросы от Шырақа» at the end of a book: who? what? how?
 *
 * Shyraq asks three simple questions one at a time and says each aloud. The child answers by
 * voice (the same recorder with voice-activity end as the talk sheet, transcribed on the server;
 * or the browser/device recogniser), or types. Each answer is checked by meaning
 * (src/lib/retell.ts) and Shyraq answers: praise, «почти, ещё…», or the right answer, gently.
 */
const COPY = {
  ru: {
    title: "Вопросы от Шырақа", loading: "Шырақ придумывает вопросы…", of: "{i} из {n}",
    voice: "Ответить голосом", stop: "Готово", listening: "Слушаю…", transcribing: "Разбираю ответ…",
    type: "Написать ответ", placeholder: "Твой ответ", send: "Ответить", checking: "Проверяю ответ…",
    next: "Следующий вопрос", results: "Итог", skip: "Не знаю", yourAnswer: "Твой ответ",
    right: "Верно", partly: "Почти", wrong: "Правильный ответ",
    summary: "Вопросы пройдены!", score: "Правильных ответов: {n} из {total}", finish: "Завершить",
    none: "Вопросы не получились, но книга прочитана, и это главное!",
    quiet: "Ответа пока не слышно. Нажми и скажи ещё раз.", problem: "Не получилось услышать. Можно написать ответ.",
    stars: "{n} из 3 звёзд",
  },
  kk: {
    title: "Шырақтың сұрақтары", loading: "Шырақ сұрақтар ойлап жатыр…", of: "{n} ішінен {i}",
    voice: "Дауыспен жауап беру", stop: "Дайын", listening: "Тыңдап тұрмын…", transcribing: "Жауабыңды тыңдап жатырмын…",
    type: "Жауапты жазу", placeholder: "Сенің жауабың", send: "Жауап беру", checking: "Жауабыңды тексеріп жатырмын…",
    next: "Келесі сұрақ", results: "Қорытынды", skip: "Білмеймін", yourAnswer: "Сенің жауабың",
    right: "Дұрыс", partly: "Сәл қалды", wrong: "Дұрыс жауап",
    summary: "Сұрақтар аяқталды!", score: "Дұрыс жауаптар: {total} ішінен {n}", finish: "Аяқтау",
    none: "Сұрақтар шықпады, бірақ кітап оқылды, ең бастысы сол!",
    quiet: "Жауап әзірге естілмеді. Басып, қайта айтып көр.", problem: "Даусың естілмеді. Жауапты жазуға болады.",
    stars: "3 жұлдыздың {n}",
  },
  en: {
    title: "Questions from Shyraq", loading: "Shyraq is thinking of questions…", of: "{i} of {n}",
    voice: "Answer by voice", stop: "Done", listening: "Listening…", transcribing: "Listening to your answer…",
    type: "Type my answer", placeholder: "Your answer", send: "Answer", checking: "Checking your answer…",
    next: "Next question", results: "See results", skip: "I don't know", yourAnswer: "Your answer",
    right: "Right", partly: "Almost", wrong: "The answer",
    summary: "All questions done!", score: "Correct answers: {n} of {total}", finish: "Finish",
    none: "No questions this time, but you finished the book, and that's what matters!",
    quiet: "I didn't hear an answer yet. Tap and say it again.", problem: "I couldn't hear you. You can type the answer.",
    stars: "{n} of 3 stars",
  },
} as const;

interface Props {
  language: Language;
  guideLanguage: Language;
  title: string;
  age: number;
  text: string;
  device: DeviceSpeech | null;
  engine: SpeechEngine | "server";
  /** The child's profile, where this device records clips for the speech service. */
  voiceProfile?: string;
  speak: boolean;
  playing: boolean;
  subscribeVoiceLevel: SubscribeVoiceLevel;
  /** automatic: a line the child did not tap for; it waits for the current line instead of cutting it. */
  play: (parts: GuideAudio[], options?: { automatic?: boolean }) => Promise<VoiceOutcome>;
  stopAudio: () => void;
  onFinished: (score?: { correct: number; total: number }) => void;
}

type Answered = AnswerCheck & { answer: string };

export function ShyraqQuestions({ language, guideLanguage, title, age, text, device, engine, voiceProfile, speak, playing, subscribeVoiceLevel, play, stopAudio, onFinished }: Props) {
  const c = COPY[guideLanguage];
  const [questions, setQuestions] = useState<StoryQuestion[] | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Answered[]>([]);
  const [checking, setChecking] = useState(false);
  const [done, setDone] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const active = useRef(true);
  const micButton = useRef<HTMLButtonElement>(null);

  const speech = useSpeechCapture(SPEECH_LANG_TAGS[language], device, engine === "server" ? "browser" : engine);
  const serverVoice = !!voiceProfile && (language === "kk" || engine === "server" || !speech.supported || speech.problem === "model" || speech.problem === "service");
  const question = questions?.[index];
  const answered = answers[index];
  const canAnswer = !!question && !answered && !checking && !done;
  const clip = useRecordedPhrase(canAnswer && serverVoice && typed === null, voiceProfile ?? "", "question-" + index, PHRASE_SECONDS,
    (segment, signal) => transcribePhrase(language, segment, signal),
    heard => { if (heard?.trim()) void submit(heard); else setNotice(c.quiet); },
    (_message, problem) => setNotice(RECORDING_COPY[guideLanguage][problem]),
    { endSilence: 1.2, onLevel: level => micButton.current?.style.setProperty("--voice-level", level.toFixed(2)) });

  useEffect(() => {
    active.current = true;
    if (language === guideLanguage) {
      void storyQuestions({ language, age, title, text }).then(list => { if (active.current) setQuestions(list); });
    } else {
      // The server generates both halves in one language. Here the prompt follows the
      // selected language and the answer is still a genuine phrase from the story.
      setQuestions(localQuestions({ text, language }).map(item => ({ ...item, question: QUESTIONS[guideLanguage][item.kind] })));
    }
    return () => { active.current = false; };
  }, [language, guideLanguage, age, title, text]);

  // Shyraq says each question once, when it appears.
  useEffect(() => {
    if (speak && question && !answers[index]) void play([{ language: guideLanguage, text: question.question }], { automatic: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question]);

  async function submit(said: string) {
    if (!question || answers[index] || checking) return;
    const answer = said.trim();
    setNotice("");
    setChecking(true);
    const result = answer
      ? await checkStoryAnswer({ language, question, answer, text, turn: index })
      : checkAnswer({ answer: "", expected: question.answer, accepted: question.accepted, language, kind: question.kind, turn: index });
    if (!active.current) return;
    setChecking(false);
    setTyped(null);
    const quote = language !== guideLanguage && result.verdict !== "right";
    const feedback = language === guideLanguage ? result.feedback
      : quote ? c[result.verdict] : answerFeedback(guideLanguage, result.verdict, question.answer, index);
    setAnswers(list => { const next = [...list]; next[index] = { ...result, answer, feedback }; return next; });
    if (speak) {
      const parts: GuideAudio[] = [{ language: guideLanguage, text: feedback }];
      if (quote) parts.push({ language, text: question.answer });
      void play(parts, { automatic: true });
    }
  }

  function next() {
    stopAudio();
    speech.reset();
    setNotice("");
    if (questions && index + 1 < questions.length) setIndex(index + 1);
    else setDone(true);
  }

  async function voice() {
    setNotice("");
    stopAudio();
    if (serverVoice) { void clip.toggle(); return; }
    if (speech.stage === "listening") {
      const said = await speech.finish();
      if (said.trim()) void submit(said); else setNotice(c.quiet);
      return;
    }
    speech.start();
  }

  function sendTyped(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (typed?.trim()) void submit(typed);
  }

  const total = questions?.length ?? 0;
  const right = answers.filter(a => a?.verdict === "right").length;
  const partly = answers.filter(a => a?.verdict === "partly").length;
  const stars = total ? Math.max(1, Math.round(((right + partly / 2) / total) * 3)) : 0;
  const listening = serverVoice ? clip.stage === "recording" : speech.stage === "listening";
  const busy = serverVoice ? clip.stage === "requesting" || clip.stage === "transcribing" : speech.stage === "model" || speech.stage === "microphone" || speech.stage === "finishing";
  const voiceAvailable = serverVoice || speech.supported;
  const typing = typed !== null || !voiceAvailable;
  const mood = checking || busy ? "think" : listening ? "listen" : answered ? (answered.verdict === "right" ? "celebrate" : "encourage") : "hello";

  return (
    <RoomSheet title={c.title} className="guide-sheet shyraq-dialog shyraq-questions space-y-4">
      {questions === null ? (
        <div className="text-center py-8" role="status">
          <ShyraqAvatar mood="think" playing={playing} subscribeVoiceLevel={subscribeVoiceLevel} />
          <p className="font-display font-extrabold text-xl mt-2">{c.loading}</p>
        </div>
      ) : total === 0 ? (
        <div className="text-center space-y-4 py-4">
          <ShyraqAvatar mood="celebrate" playing={playing} subscribeVoiceLevel={subscribeVoiceLevel} />
          <p className="shyraq-reply">{c.none}</p>
          <button className="btn-primary w-full" onClick={() => onFinished()}>{c.finish}</button>
        </div>
      ) : done ? (
        <div className="space-y-4">
          <div className="text-center">
            <ShyraqAvatar mood="celebrate" playing={playing} subscribeVoiceLevel={subscribeVoiceLevel} />
            <h2 className="font-display font-extrabold text-2xl">{c.summary}</h2>
            <div className="retell-stars" role="img" aria-label={c.stars.replace("{n}", String(stars))}>
              {[1, 2, 3].map(n => <Star key={n} size={34} strokeWidth={2.4} aria-hidden="true" data-on={n <= stars || undefined} />)}
            </div>
            <p className="font-display font-bold text-lg">{c.score.replace("{n}", String(right)).replace("{total}", String(total))}</p>
          </div>
          <ol className="question-summary" lang={guideLanguage}>
            {questions.map((q, i) => <li key={i} data-verdict={answers[i]?.verdict ?? "wrong"}>
              <span className="question-mark" aria-label={c[answers[i]?.verdict ?? "wrong"]}>{answers[i]?.verdict === "right" ? <Check size={18} strokeWidth={3} aria-hidden="true" /> : answers[i]?.verdict === "partly" ? "½" : <Lightbulb size={16} strokeWidth={2.4} aria-hidden="true" />}</span>
              <span><b>{q.question}</b><br /><span lang={language}>{q.answer}</span></span>
            </li>)}
          </ol>
          <button className="btn-primary w-full" onClick={() => { stopAudio(); onFinished({ correct: right, total }); }}>{c.finish}</button>
        </div>
      ) : question ? (
        <div className="space-y-4">
          <div className="question-progress">
            <p className="eyebrow">{c.title}</p>
            <span>{c.of.replace("{i}", String(index + 1)).replace("{n}", String(total))}</span>
          </div>
          <div className="question-dots" aria-hidden="true">
            {questions.map((_, i) => <i key={i} data-state={answers[i]?.verdict ?? (i === index ? "current" : undefined)} />)}
          </div>
          <div className="text-center">
            <ShyraqAvatar mood={mood} playing={playing} subscribeVoiceLevel={subscribeVoiceLevel} />
          </div>
          <h2 className="shyraq-reply question-text" lang={guideLanguage}>{question.question}</h2>

          {answered ? (
            <>
              <div className="answer-card" data-verdict={answered.verdict} role="status">
                <p className="answer-verdict" lang={guideLanguage}>
                  <span className="question-mark" role="img" aria-label={c[answered.verdict]}>
                    {answered.verdict === "right" ? <Check size={20} strokeWidth={3} aria-hidden="true" /> : <Lightbulb size={20} strokeWidth={2.4} aria-hidden="true" />}
                  </span>
                  <span>{answered.feedback}{language !== guideLanguage && answered.verdict !== "right" &&
                    <> · <span lang={language}>{question.answer}</span></>}</span>
                </p>
                {answered.answer && <p className="answer-said"><span>{c.yourAnswer}:</span> <span lang={language}>{answered.answer}</span></p>}
              </div>
              <button className="btn-primary w-full" onClick={next}>{index + 1 < total ? c.next : c.results}</button>
            </>
          ) : checking ? (
            <p role="status" className="text-center font-bold">{c.checking}</p>
          ) : (
            <>
              {typing ? (
                <form className="shyraq-form" onSubmit={sendTyped}>
                  <input aria-label={c.placeholder} placeholder={c.placeholder} value={typed ?? ""} maxLength={200} autoFocus={typed !== null}
                    lang={language} onChange={event => setTyped(event.target.value)} />
                  <button className="round-control" aria-label={c.send} disabled={!typed?.trim()}><ArrowUp size={20} aria-hidden="true" /></button>
                </form>
              ) : (
                <button ref={micButton} type="button" className="btn-primary w-full shyraq-mic" data-stage={serverVoice ? clip.stage : speech.stage}
                  disabled={busy} onClick={() => void voice()}>
                  {listening ? <Square size={20} aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}
                  {listening ? c.stop : busy ? c.transcribing : c.voice}
                </button>
              )}
              {listening && <p role="status" className="shyraq-listening">{c.listening}</p>}
              {(!serverVoice && speech.text) && <p className="answer-draft" lang={language}>{speech.text}</p>}
              {notice && <p role="status" className="text-center text-sm">{notice}</p>}
              {!serverVoice && speech.problem && !typing && <p role="alert" className="text-center text-sm">{c.problem}</p>}
              {!typing && <button type="button" className="btn-ghost w-full" onClick={() => { clip.cancel(); speech.pause(); setTyped(speech.text); }}>{c.type}</button>}
              <button type="button" className="w-full text-sm font-bold text-ink-faint py-2" onClick={() => { clip.cancel(); speech.cancel(); void submit(""); }}>{c.skip}</button>
            </>
          )}
        </div>
      ) : null}
    </RoomSheet>
  );
}
