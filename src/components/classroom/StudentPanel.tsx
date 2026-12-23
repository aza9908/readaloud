import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { unitCount } from "@/lib/childCopy";
import { BookOpen, UserRound, CheckCircle, Hourglass, KeyRound, Send, ShieldCheck } from "lucide-react";
import { LANGUAGES, type Language } from "@/lib/types";
import { useClassroom, type Match, type Student, type StudentAction } from "@/lib/classroom";
import { copy, type Labels } from "./copy";
import { cleanCode, step, validCode } from "./model";
import { Clock, Notice, Results } from "./Shared";
import ReadChallenge from "./ReadChallenge";

export default function StudentPanel({ profileId, language, setReading }: {
  profileId:string; language:Language; setReading:(value:boolean)=>void;
}) {
  const c = copy[language];
  const [, navigate] = useLocation();
  const query = useMemo<StudentAction>(() => ({action:"student"}), []);
  const state = useClassroom<Student, StudentAction>(query, profileId);
  const { data, now, send, busy } = state;
  const [code, setCode] = useState("");
  const stage = data && (now - data.now > 30000 ? "none" : step(data, now));
  const m = data?.status === "approved" ? data.match : null;
  const inProgress = stage === "read" || stage === "quiz";
  useEffect(() => { setReading(inProgress); }, [inProgress, setReading]);
  return <>
    <Notice c={c} state={state}/>
    {stage === "none" && <form className="cr-card cr-welcome" onSubmit={async e => {
      e.preventDefault();
      if (!validCode(code) || busy) return;
      if (await send({action:"join", code:cleanCode(code)})) setCode("");
    }}>
      <KeyRound className="cr-badge"/><h2>{c.enter}</h2><p>{c.privacy}</p>
      <label className="cr-stack">{c.code}
        <input className="cr-input" autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false}
          maxLength={30} value={code} disabled={busy} onChange={e => setCode(e.target.value)}/>
      </label>
      <button className="cr-primary" disabled={!validCode(code) || busy}><Send size={18}/>{c.join}</button>
    </form>}
    {stage === "none" && <button className="cr-text" onClick={() => navigate("/profiles", {replace:true})}>
      <UserRound size={19}/>{c.profile}
    </button>}
    {data && stage !== "none" && <>
      <div className="cr-row cr-identity"><b>{c.seat} № {data.seat}</b>
        {m && m.state === "live" ? <Clock match={m} now={now} c={c}/> :
          data.number != null && <span>{c.class} № {data.number}</span>}
      </div>
      {stage === "pending" && <section className="cr-card cr-welcome">
        <Hourglass className="cr-badge"/><h2>{c.pendingTitle}</h2><p>{c.pendingHint}</p>
      </section>}
      {stage === "waiting" && <section className="cr-card cr-welcome">
        <ShieldCheck className="cr-badge"/><h2>{c.waiting}</h2><p>{c.waitHint}</p>
      </section>}
      {m && <div className="cr-stack" key={m.id}>
        {(stage === "countdown" || stage === "invite") && <section className="cr-card cr-welcome">
          <BookOpen className="cr-badge"/><h2>{c.ready}</h2>
          <strong>{LANGUAGES.find(item => item.value === m.language)?.label} · {unitCount(language,"words",m.wordCount)}</strong>
          <p>{c.intro} {c.mic}</p>
          <button className="cr-primary" disabled={busy || stage === "countdown"} onClick={() => {
            void send({action:"begin",matchId:m.id});
          }}>{c.begin}</button>
        </section>}
        {stage === "read" && <ReadChallenge c={c} match={m} busy={busy} finish={() => void send({action:"read",matchId:m.id})}/>}
        {stage === "quiz" && <Quiz c={c} match={m} busy={busy} finish={answers => void send({action:"answer",matchId:m.id,answers})}/>}
        {(stage === "done" || stage === "ended") && <>
          <h2><CheckCircle/>{stage === "done" ? c.done : c.closed}</h2>
          <Results c={c} match={m} seat={data.seat}/>
        </>}
      </div>}
      {data.status === "approved" && !inProgress && <button className="cr-primary" disabled={busy || state.offline}
        onClick={() => navigate("/class-library?profile=" + encodeURIComponent(profileId))}>
        <BookOpen size={21}/>{c.library}
      </button>}
      {!inProgress && <button className="cr-text" disabled={busy} onClick={() => {
        if (window.confirm(c.confirmLeave)) void send({action:"leave"});
      }}>{stage === "pending" ? c.cancel : c.leave}</button>}
    </>}
  </>;
}

function Quiz({c,match,busy,finish}:{ c:Labels; match:Match; busy:boolean; finish:(answers:number[])=>void }) {
  const questions = match.questions!;
  const [answers, choose] = useState(() => questions.map(() => -1));
  return <form className="cr-stack" onSubmit={e => {
    e.preventDefault();
    if (!busy && !answers.includes(-1)) finish(answers);
  }}>
    <h2>{c.quiz}</h2>
    {questions.map((q,i) => <fieldset className="cr-card" disabled={busy} lang={match.language} key={i}>
      <legend>{i + 1}. {q.text}</legend>
      {q.options.map((option,j) => <label key={j} className="cr-answer">
        <input type="radio" name={"q" + i} checked={answers[i] === j} required
          onChange={() => choose(prev => prev.map((a,k) => i === k ? j : a))}/>{option}
      </label>)}
    </fieldset>)}
    <button className="cr-primary" disabled={busy || answers.includes(-1)}>{c.send}</button>
  </form>;
}
