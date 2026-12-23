import { useEffect, useState } from "react";
import { Check, Copy, Flag, GraduationCap, KeyRound, Plus, School, Trash2, UsersRound } from "lucide-react";
import { EDUCATION } from "@/lib/classPlans";
import { LANGUAGES, type Language } from "@/lib/types";
import { useClassroom, type Code, type Teacher, type TeacherAction } from "@/lib/classroom";
import { copy, type Labels } from "./copy";
import { Clock, Notice, Results } from "./Shared";

const query: TeacherAction = { action:"teacher" };
export default function TeacherPanel({ language, onPlans }: { language:Language; onPlans:()=>void }) {
  const c = copy[language];
  const state = useClassroom<Teacher, TeacherAction>(query);
  const { data, now, busy, send } = state;
  const [size, setSize] = useState("20");
  const [selected, select] = useState("");
  const [lang, setLang] = useState(language);
  // Codes are shown once by the server. Keep them only while this page is open.
  const [codes, setCodes] = useState<Record<string, Code[]>>({});
  const active = !!data?.plan && (!data.expiresAt || data.expiresAt > now);
  useEffect(() => { if (!active) setCodes({}); }, [active]);
  const room = data?.classes.find(r => r.id === selected) ?? data?.classes[0];
  const match = room?.match;
  const live = match?.state === "live" && now < match.endsAt;
  const approved = room?.seats.filter(s => s.status === "approved").length ?? 0;
  const create = async () => {
    if (!data || !Number.isInteger(+size) || +size < 1 || +size > 20) return;
    const result = await send({action:"create", size:+size});
    const fresh = result?.classes.find(r => r.id === result.codes?.[0]?.classId);
    if (fresh) {
      select(fresh.id);
      if (result?.codes) setCodes(prev => ({...prev, [fresh.id]:result.codes!}));
    }
  };
  const issue = async (seat:number) => {
    if (!room) return;
    const result = await send({action:"issue", classId:room.id, seat});
    if (result?.codes) setCodes(prev => ({ ...prev, [room.id]: [
      ...(prev[room.id] ?? []).filter(old => old.seat !== seat), ...result.codes!,
    ] }));
  };
  return <>
    <Notice c={c} state={state}/>
    {!active && data && <section className="cr-card cr-welcome">
      <GraduationCap className="cr-badge"/><h2>{c.pitch}</h2><p>{c.lead}</p>
      <strong>{c.prices}</strong>
      {EDUCATION.map(item => <div className="cr-plan" key={item.id}>
        {item.plan === "class" ? <UsersRound/> : <School/>}
        <div><strong>{c[item.plan]}</strong><p>{item.classes === 1 ? c.single : c.many}</p></div>
        <b>{item.kzt.toLocaleString("ru-KZ")} ₸/{c.month}</b>
      </div>)}
    </section>}
    {active && data && <>
      <section className="cr-card">
        {room && <label className="cr-row"><strong>{c[data.plan!]}</strong>
          <select aria-label={c.class} value={room.id} disabled={busy} onChange={e => select(e.target.value)}>
            {data.classes.map(r => <option value={r.id} key={r.id}>{c.class} № {r.number}</option>)}
          </select>
        </label>}
        {data.classes.length < data.maxClasses && <details key={data.classes.length} open={!room}>
          <summary><Plus size={18}/>{c.create}</summary>
          <form className="cr-stack" onSubmit={e => { e.preventDefault(); void create(); }}>
            <label className="cr-row">{c.size}
              <input type="number" min="1" max="20" step="1" required inputMode="numeric" value={size}
                onChange={e => setSize(e.target.value)} />
            </label>
            <button className="cr-primary" disabled={busy || !size}>{c.create}</button>
          </form>
        </details>}
      </section>
      {room && <>
        <section className="cr-card" key={room.id}>
          <h2><Flag/>{c.race}</h2>
          {live ? <>
            <strong lang={match.language}>{match.title}</strong>
            <Clock match={match} now={now} c={c} />
            <button className="cr-secondary" disabled={busy} onClick={() => {
              if (window.confirm(c.confirmEnd)) void send({action:"end", classId:room.id, matchId:match.id});
            }}>{c.end}</button>
          </> : <>
            <p>{c.intro}</p>
            <label className="cr-row">{c.language}
              <select value={lang} onChange={e => setLang(e.target.value as Language)}>
                {LANGUAGES.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
              </select>
            </label>
            <button className="cr-primary" disabled={busy || !approved} onClick={() => void send({
              action:"start", classId:room.id, language:lang,
            })}>{c.start} · {approved}/{room.seats.length}</button>
          </>}
        </section>
        {match && <Results match={match} c={c}/>}
        <section className="cr-card">
          <h2><UsersRound/>{c.roster} · {approved}/{room.seats.length}</h2>
          <p>{c.codes} {c.verify}</p>
          <ol>{room.seats.map(s => {
            const code = codes[room.id]?.find(item => item.classId === room.id && item.seat === s.seat && item.expiresAt > now);
            const invite = s.status === "invited";
            return <li key={room.id + "/" + s.seat} className="cr-seat" data-state={s.status}>
              <div><strong>{c.seat} № {s.seat}</strong>
                {invite && code ? <SeatCode key={code.code} code={code.code} c={c}/> : <p>{c[s.status]}</p>}
              </div>
              <div className="cr-actions">
                {s.status === "pending" && <button className="cr-primary" disabled={busy || !s.requestId} onClick={() => {
                  if (s.requestId) void send({action:"approve", classId:room.id, seat:s.seat, requestId:s.requestId});
                }}><Check size={18}/>{c.approve}</button>}
                {s.status === "empty" || invite ?
                  <button className="cr-secondary" disabled={busy} onClick={() => {
                    if (!invite || window.confirm(c.confirmIssue)) void issue(s.seat);
                  }}><KeyRound size={17}/>{invite ? c.renew : c.issue}</button> :
                  <button className="cr-text" disabled={busy} onClick={() => {
                    if (window.confirm(c.confirmRevoke)) void send({action:"revoke", classId:room.id, seat:s.seat});
                  }}>{s.status === "pending" ? c.reject : c.revoke}</button>}
              </div>
            </li>;
          })}</ol>
          <button className="cr-text cr-danger" disabled={busy || live} onClick={() => {
            if (window.confirm(c.confirmDelete)) void send({action:"delete", classId:room.id});
          }}><Trash2 size={18}/>{c.del}</button>
        </section>
      </>}
    </>}
    <button className={active ? "cr-secondary" : "cr-primary"} disabled={busy} onClick={onPlans}>{c.plans}</button>
  </>;
}

function SeatCode({code,c}:{code:string; c:Labels}) {
  const [status, set] = useState("");
  return <div>
    <button className="cr-code" aria-label={c.copy + " " + code} onClick={async () => {
      try { await navigator.clipboard.writeText(code); set(c.copied); } catch { set(c.fail); }
    }}><span>{code}</span><Copy size={15}/></button>
    {status && <p role="status">{status}</p>}
  </div>;
}
