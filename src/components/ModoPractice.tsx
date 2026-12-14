import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Clock3 } from "lucide-react";
import { CloseButton, RoomSheet } from "./RoomControls";
import { SkillBreakdown } from "./SkillBreakdown";
import { useFamilyReaders } from "./FamilyReaders";
import { canUseGradeFour, skillsCopy } from "@/lib/literacy";
import { MODO_MS, practicePaper, practiceScore, secondsLeft, type PracticeLanguage } from "@/lib/modo";
import { db, doc, updateDoc } from "@/lib/bookserStore";
import type { Language } from "@/lib/types";

const labels = {
  ru: { info: "Два текста · 10 заданий · 20 минут", instructions: "Читай в своём темпе. К текстам можно возвращаться. Подсказки откроются после завершения.",
    start: "Начать", finish: "Завершить", next: "Дальше", prev: "Назад", read: "К текстам", answer: "К заданиям",
    result: "Твой результат", missing: "Без ответа", time: "Время вышло", again: "Проверить себя", right: "Верно!", correct: "Ответ", saved: "Сохранено в отчёте",
    failed: "Не удалось сохранить результат", save: "Повторить", end: "Готово", confirm: "Завершить тренировку?", more: "Продолжить", pending: "Сохраняю…" },
  kk: { info: "Екі мәтін · 10 тапсырма · 20 минут", instructions: "Асықпай оқы. Мәтіндерге қайта оралуға болады. Көмек жаттығудан кейін беріледі.",
    start: "Бастау", finish: "Аяқтау", next: "Келесі", prev: "Артқа", read: "Мәтіндерге", answer: "Тапсырмаларға",
    result: "Нәтижең", missing: "Жауап берілмеді", time: "Уақыт бітті", again: "Өзіңді тексер", right: "Дұрыс!", correct: "Жауабы", saved: "Есепке сақталды",
    failed: "Нәтиже сақталмады", save: "Қайталау", end: "Дайын", confirm: "Жаттығуды аяқтайсың ба?", more: "Жалғастыру", pending: "Сақтап жатырмын…" },
};
type Run = { language: PracticeLanguage; deadline: number; answers: string[]; index: number; finished?: number };
function restore(key: string): Run | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (r && ["ru", "kk"].includes(r.language) && Number.isSafeInteger(r.deadline) &&
        Number.isInteger(r.index) && r.index >= 0 && r.index < 10 && Array.isArray(r.answers) && r.answers.length === 10 &&
        r.answers.every((s: unknown) => typeof s === "string")) return r;
  } catch { /* Session storage may be disabled. */ }
  return null;
}

type Props = { uid: string; profileId: string; language: Language; close: () => void };

export default function ModoPractice(props: Props) {
  const { profiles } = useFamilyReaders();
  // Do not restore a saved timer or write a result before checking the live reader.
  if (!canUseGradeFour(profiles?.find(p => p.id === props.profileId)?.age)) return null;
  return <PracticeRun {...props} />;
}

function PracticeRun({ uid, profileId, language, close }: Props) {
  const key = "bookser.modo.1/" + uid + "/" + profileId;
  const [run, setRun] = useState<Run | null>(() => restore(key));
  const [choice, setChoice] = useState<PracticeLanguage>(language === "kk" ? "kk" : "ru");
  const lang = run?.language ?? choice;
  const uiLanguage = !run && language === "en" ? "en" : lang;
  const c = labels[lang], t = skillsCopy[uiLanguage];
  const intro = uiLanguage === "en" ? {
    info: "2 texts · 10 questions · 20 minutes",
    instructions: "Choose Kazakh or Russian for the practice. You can return to the texts at any time.",
    start: "Start practice",
  } : c;
  const [source, setSource] = useState<number | null>(run ? null : 0);
  const [confirm, setConfirm] = useState(false);
  const [review, setReview] = useState<Record<number, string>>({});
  const [now, setNow] = useState(Date.now);
  const [save, setSave] = useState<"pending" | "failed" | "saved">("pending");
  const [attempt, setAttempt] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const { questions, texts } = useMemo(() => practicePaper(lang), [lang]);
  const deadline = run?.deadline, finished = run?.finished;
  const left = secondsLeft(deadline ?? now, now);
  const index = run?.index ?? 0;
  const current = questions[index];
  const score = run && practiceScore(lang, run.answers);
  const missing = run?.answers.filter(a => !a).length ?? 0;
  useEffect(() => {
    if (!deadline || finished) return;
    const refresh = () => {
      const at = Date.now();
      setNow(at);
      if (at >= deadline) setRun(r => r && !r.finished ? { ...r, finished: deadline } : r);
    };
    refresh();
    const timer = window.setInterval(refresh, 500);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [deadline, finished]);
  useEffect(() => {
    if (!run) return;
    try { sessionStorage.setItem(key, JSON.stringify(run)); } catch { /* In-memory practice still works. */ }
  }, [key, run]);
  useEffect(() => {
    if (!run?.finished) return;
    let live = true;
    setSave("pending");
    const lastPractice = { ...practiceScore(lang, run.answers), language: lang, finished: run.finished };
    void updateDoc(doc(db, "users", uid, "profiles", profileId), { lastPractice }).then(() => {
      if (!live) return;
      try { sessionStorage.removeItem(key); } catch { /* unavailable */ }
      setSave("saved");
    }, () => { if (live) setSave("failed"); });
    return () => { live = false; };
  }, [attempt, run, key, profileId, uid, lang]);
  useEffect(() => {
    root.current?.closest(".room-sheet")?.scrollTo({ top: 0, behavior: "instant" });
  }, [source, index, confirm, deadline, finished]);
  function start() {
    const at = Date.now();
    setNow(at); setSource(0);
    setRun({ language: choice, deadline: at + MODO_MS, index: 0, answers: Array(10).fill("") });
  }
  function select(answer: string) {
    if (!run || run.finished || Date.now() >= run.deadline) return;
    const answers = [...run.answers];
    answers[index] = answer;
    setRun({ ...run, answers });
  }
  function go(i: number) {
    if (!run || run.finished) return;
    setSource(null);
    setRun({ ...run, index: i });
  }
  function exit() {
    if (run && !finished) setConfirm(true);
    else close();
  }
  return <RoomSheet title={t.practice} className="modo-sheet" onClose={exit} returnFocus=".guide-settings-button">
    <div className="modo-content" ref={root} lang={uiLanguage}>
      <header>
        <strong>{t.practice}<small>{t.grade}</small></strong>
        {run && !finished && <span className="modo-clock" role="timer"><Clock3 size={17} aria-hidden="true" />
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>}
        <CloseButton onClick={exit} />
      </header>
      {!run ? <>
        <div className="modo-switch">
          {(["kk","ru"] as const).map(l => <button key={l} lang={l} aria-pressed={lang === l} onClick={() => setChoice(l)}>{l === "ru" ? "Русский" : "Қазақша"}</button>)}
        </div>
        <h2>{intro.info}</h2>
        <ol lang={lang}>{texts.map((text, i) => <li key={i}>{i+1}. {text.title}</li>)}</ol>
        <p>{intro.instructions}</p>
        <footer><button className="btn-primary" onClick={start}>{intro.start}</button></footer>
      </> : finished && score ? <>
        <h2>{finished === run.deadline ? c.time : c.result} · {score.correct} / 10</h2>
        <SkillBreakdown skills={score.skills} language={lang} />
        <p role="status">{c[save]} {save === "failed" && <button className="btn-ghost" onClick={() => setAttempt(a => a + 1)}>{c.save}</button>}</p>
        {score.correct !== 10 && <h3>{t.review}</h3>}
        {questions.map((q, i) => q.answer === run.answers[i] ? null :
          <details key={i}><summary>{i + 1}. {q.question}</summary>
            <div className="reading-clue">
              <strong>{t.retry}</strong>
              {q.evidence.map(p => <p key={p}>{p}</p>)}
            </div>
            {review[i] ? <p role="status">{review[i] === q.answer ? c.right : c.correct + " · " + q.answer}</p> :
              <div className="task-options" aria-label={c.again}>{q.choices.map(a =>
                <button key={a} onClick={() => setReview(old => ({ ...old, [i]: a }))}>{a}</button>)}</div>}
          </details>)}
        <footer><button className="btn-primary" onClick={close}>{c.end}</button></footer>
      </> : confirm ? <>
        <h2>{c.confirm}</h2>
        <p>{c.missing} · {missing}</p>
        <button className="btn-primary" onClick={() => setConfirm(false)}>{c.more}</button>
        <button className="btn-ghost" onClick={() => setRun({ ...run, finished: Math.min(Date.now(), run.deadline) })}>{c.finish}</button>
      </> : source !== null ? <>
        <div className="modo-switch">
          {texts.map((text, i) => <button key={i} aria-pressed={i === source} onClick={() => setSource(i)}>{i+1}. {text.title}</button>)}
        </div>
        <article>{texts[source].paragraphs.map((p, i) => <p key={i}>{p}</p>)}</article>
        <footer>
          <button className="btn-ghost" onClick={() => setSource(1 - source)}>{source ? "← 1" : "2 →"}</button>
          <button className="btn-primary" onClick={() => go(index)}>{c.answer}</button>
        </footer>
      </> : <>
        <nav className="modo-numbers">
          {questions.map((q, i) => <button key={q.question} data-filled={!!run.answers[i]} aria-current={i === index ? "step" : undefined} onClick={() => go(i)}>{i + 1}</button>)}
        </nav>
        <button className="btn-ghost" onClick={() => setSource(current.source)}><BookOpen aria-hidden="true" size={18} /> {c.read}</button>
        <h2>{index+1}. {current.question}</h2>
        <div className="task-options">{current.choices.map(a => <button key={a} aria-pressed={run.answers[index] === a} onClick={() => select(a)}>{a}</button>)}</div>
        <footer>
          <button className="btn-ghost" disabled={!index} onClick={() => go(index-1)}>{c.prev}</button>
          <button className="btn-primary" onClick={() => index < 9 ? go(index + 1) : setConfirm(true)}>{index < 9 ? c.next : c.finish}</button>
        </footer>
      </>}
    </div>
  </RoomSheet>;
}
