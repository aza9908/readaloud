import { Clock3, RefreshCw, Trophy } from "lucide-react";
import type { Match } from "@/lib/classroom";
import type { Labels } from "./copy";
import { remaining, standings } from "./model";

export function Notice({ c, state }: { c: Labels; state: {
  problem:string; offline:boolean; busy:boolean; retry:()=>void; data?:unknown;
} }) {
  const { problem, offline, busy, retry, data } = state;
  if (!problem && !offline) return data ? null : <p role="status">{c.wait}</p>;
  const message: Record<string, string> = {
    "invalid-code":c.invalid, "busy":c.tooMany, "permission-denied":c.denied, "match-closed":c.closed,
    "too-fast":c.fast, "seat-unavailable":c.changed, "already-joined":c.changed,
    "match-active":c.changed, "class-limit":c.changed, "plan-required":c.plans, "network":c.offline,
  };
  return <div className="cr-notice" role="alert">
    <span>{problem ? message[problem] ?? c.fail : c.offline}</span>
    <button className="cr-icon" aria-label={c.retry} disabled={busy} onClick={retry}><RefreshCw size={19}/></button>
  </div>;
}

export function Clock({ c, match, now }: { c:Labels; match:Match; now:number }) {
  if (match.state !== "live" || now >= match.endsAt) return null;
  const waiting = now < match.startsAt;
  return <strong className="cr-clock" role="timer"><Clock3 size={17}/>{waiting ? c.countdown : c.left}
    <span>{remaining((waiting ? match.startsAt : match.endsAt) - now)}</span>
  </strong>;
}

export function Results({ c, match, seat }: {c:Labels; match:Match; seat?:number}) {
  const rows = standings(match.results.filter(row => row.wpm != null || row.correct != null));
  return <section className="cr-card">
    <h2><Trophy/>{c.results}</h2>
    <p>{rows.length ? c.order : c.noResults}</p>
    {rows.length > 0 && <table className="cr-results">
      <thead><tr><th>{c.seat}</th><th>{c.correct}</th><th>{c.pace}</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.seat} data-me={r.seat === seat}>
        <th scope="row">№ {r.seat}{r.seat === seat && " · " + c.mine}</th>
        <td>{r.correct == null ? "—" : r.correct + " / 3"}</td><td>{r.wpm ?? "—"}</td>
      </tr>)}</tbody>
    </table>}
  </section>;
}
