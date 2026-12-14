import { useState, type ReactNode } from "react";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { dayCount, LIBRARY_COPY, PROGRESS } from "@/lib/childCopy";
import { READER_COPY } from "@/lib/readerCopy";
import { REPORT_COPY, reportDuration } from "@/lib/reportCopy";
import { dayBefore, readingReport } from "@/lib/readingReport";
import { SkillBreakdown } from "./SkillBreakdown";
import { processes, skillsCopy } from "@/lib/literacy";
import type { ChildProfile, ReadingSession } from "@/lib/types";

export function FamilyReadingReport({ sessions, practice }: { sessions: ReadingSession[]; practice?: ChildProfile["lastPractice"] }) {
  const { language } = useGuidePreferences();
  const copy = REPORT_COPY[language];
  const number = new Intl.NumberFormat(language);
  const [period, setPeriod] = useState(30);
  const stats = readingReport(sessions, period ? dayBefore(new Date(), period - 1) : "");
  const c = skillsCopy[language];
  const [exported, setExported] = useState("");
  const [copied, setCopied] = useState(false);
  const previous = period ? readingReport(sessions, dayBefore(new Date(), 2 * period - 1), dayBefore(new Date(), period)) : null;
  const hasSkills = processes.some(key => stats.skills[key].total);
  const assessed = stats.matched + stats.practice;
  const metrics = [
    [PROGRESS[language].words, number.format(stats.words)], [copy.skipped, number.format(stats.skipped)],
    [copy.days, number.format(stats.activeDays.size)], [LIBRARY_COPY[language].time, reportDuration(language, stats.ms)],
    [copy.pace, stats.pace === null ? "—" : number.format(stats.pace) + " " + READER_COPY[language].wpm],
    [c.oral, stats.accuracy === null ? "—" : stats.accuracy + "%"],
    [PROGRESS[language].books, number.format(stats.books)],
  ];
  const pace = (value: number | null) => value == null ? "—" : value + " " + READER_COPY[language].wpm;
  const accuracy = (value: number | null) => value == null ? "—" : value + "%";
  const comparison = previous && (previous.pace !== null || previous.accuracy !== null)
    ? c.before + " · " + pace(previous.pace) + " → " + pace(stats.pace) + " · " + accuracy(previous.accuracy) + " → " + accuracy(stats.accuracy) : "";
  const exportReport = async () => {
    const practiceLines = practice && (!period || practice.finished >= new Date(dayBefore(new Date(), period - 1) + "T00:00:00").getTime())
      ? [c.practice + " · " + practice.language.toUpperCase() + " · " + new Date(practice.finished).toLocaleDateString(language),
        ...processes.flatMap(k => { const row = practice.skills?.[k]; return row ? [c[k] + " — " + row.correct + "/" + row.total] : []; })] : [];
    const lines = [copy.title + " · " + (period ? dayCount(language, period) : copy.all),
      ...metrics.map(([k, v]) => k + " — " + v), c.explanation, comparison, hasSkills ? c.first : "",
      ...processes.filter(k => stats.skills[k].total).map(k => {
        const row = stats.skills[k];
        return c[k] + " — " + row.correct + "/" + row.total + " · " + c.fixed + " — " + row.corrected;
      }), ...practiceLines].filter(Boolean).join("\n");
    try { await navigator.clipboard.writeText(lines); setCopied(true); }
    catch { setExported(lines); }
  };
  return <section lang={language} className="card family-reading-report" aria-label={copy.detail}>
    <div className="report-section-heading">
      <h2>{copy.title}</h2>
      <div className="report-period" role="group" aria-label={copy.period}>
        {[7, 30, 0].map(value => <button type="button" aria-pressed={period === value} key={value} onClick={() => { setPeriod(value); setCopied(false); setExported(""); }}>
          {value ? dayCount(language, value) : copy.all}
        </button>)}
      </div>
    </div>
    <dl className="report-figures">{metrics.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <p className="report-footnote">{c.explanation}</p>
    {comparison && <p className="reading-clue">{comparison}</p>}
    <div className="report-notes">
      <section><h3>{copy.pronunciation}</h3>
        <p>{assessed ? <>{copy.matches} — <strong className="report-ratio">{copy.ratio(stats.matched, assessed)}</strong>.</> : copy.noAttempts}</p>
        {stats.practice > 0 && <p>{copy.retries} — {stats.practice}.</p>}
        {stats.unclear > 0 && <p>{copy.unscored} — {stats.unclear}.</p>}
      </section>
      <section><h3>{copy.comprehension}</h3>
        {hasSkills ? <SkillBreakdown skills={stats.skills} language={language} /> : <p>{stats.questions ? <>{copy.correct} — <strong className="report-ratio">{copy.ratio(stats.correct, stats.questions)}</strong>.</> : copy.noAnswers}</p>}
      </section>
    </div>
    {practice && (!period || practice.finished >= new Date(dayBefore(new Date(), period - 1) + "T00:00:00").getTime()) &&
      <details className="practice-result"><summary>{c.practice} · {practice.language.toUpperCase()} · {new Date(practice.finished).toLocaleDateString(language)} · {practice.correct}/{practice.total}</summary>
        <SkillBreakdown skills={practice.skills} language={language} />
      </details>}
    <button className="btn-ghost" type="button" onClick={exportReport}>{copied ? c.copied : c.teacher}</button>
    {exported && <textarea className="w-full" readOnly rows={8} onFocus={e => e.target.select()} value={exported} />}
    {stats.legacy && <p className="report-footnote">{copy.legacy}</p>}
  </section>;
}

export function SessionDetail({ session: s }: { session: ReadingSession }) {
  const { language } = useGuidePreferences();
  const copy = REPORT_COPY[language];
  const sound = s.pronunciation;
  const page = s.pageCount ? READER_COPY[language].pageOf(s.currentPage + 1, s.pageCount) : copy.page(s.currentPage + 1);
  const original = (words: string[]) => <bdi lang={s.language}>{words.join(", ")}</bdi>;
  const items: [string, ReactNode][] = [
    [s.completed ? copy.finished : copy.bookmark, page + (s.positionPct !== undefined ? " · " + s.positionPct + "%" : "")],
    [copy.location, !s.completed && (s.nextWord ? <>{copy.next} {original([s.nextWord])}</> : copy.position + " " + (s.currentWordIndex + 1))],
    [copy.skipped, s.skippedWords],
    [copy.practiceWords, !!s.struggledWords?.length && original(s.struggledWords)],
    [copy.speech, sound ? copy.result(sound.matched, sound.practice, sound.unclear) : copy.noSpeech],
    [copy.sounds, !!sound?.practiceWords?.length && original(sound.practiceWords)],
    [copy.quiz, s.quiz && (s.quiz.skills ? <SkillBreakdown skills={s.quiz.skills} language={language} /> : copy.ratio(s.quiz.correct, s.quiz.total))],
    [copy.retell, s.retell && <>{copy.ratio(s.retell.score, 100)} · {s.retell.missed.length
      ? <>{copy.missed} — {original(s.retell.missed)}</> : copy.complete}</>],
  ];
  return <dl lang={language} className="report-session-details">
    {items.map(([label, value]) => value !== false && value != null && <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}
