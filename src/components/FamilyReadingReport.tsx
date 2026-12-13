import { useState, type ReactNode } from "react";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { dayCount, LIBRARY_COPY, PROGRESS } from "@/lib/childCopy";
import { READER_COPY } from "@/lib/readerCopy";
import { REPORT_COPY, reportDuration } from "@/lib/reportCopy";
import { dayBefore, readingReport } from "@/lib/readingReport";
import type { ReadingSession } from "@/lib/types";

export function FamilyReadingReport({ sessions }: { sessions: ReadingSession[] }) {
  const { language } = useGuidePreferences();
  const copy = REPORT_COPY[language];
  const number = new Intl.NumberFormat(language);
  const [period, setPeriod] = useState(30);
  const stats = readingReport(sessions, period ? dayBefore(new Date(), period - 1) : "");
  const assessed = stats.matched + stats.practice;
  const metrics = [
    [PROGRESS[language].words, number.format(stats.words)], [copy.skipped, number.format(stats.skipped)],
    [copy.days, number.format(stats.activeDays.size)], [LIBRARY_COPY[language].time, reportDuration(language, stats.ms)],
    [copy.pace, stats.pace === null ? "—" : number.format(stats.pace) + " " + READER_COPY[language].wpm],
    [PROGRESS[language].books, number.format(stats.books)],
  ];
  return <section lang={language} className="card family-reading-report" aria-label={copy.detail}>
    <div className="report-section-heading">
      <h2>{copy.title}</h2>
      <div className="report-period" role="group" aria-label={copy.period}>
        {[7, 30, 0].map(value => <button type="button" aria-pressed={period === value} key={value} onClick={() => setPeriod(value)}>
          {value ? dayCount(language, value) : copy.all}
        </button>)}
      </div>
    </div>
    <dl className="report-figures">{metrics.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <div className="report-notes">
      <section><h3>{copy.pronunciation}</h3>
        <p>{assessed ? <>{copy.matches} — <strong className="report-ratio">{copy.ratio(stats.matched, assessed)}</strong>.</> : copy.noAttempts}</p>
        {stats.practice > 0 && <p>{copy.retries} — {stats.practice}.</p>}
        {stats.unclear > 0 && <p>{copy.unscored} — {stats.unclear}.</p>}
      </section>
      <section><h3>{copy.comprehension}</h3>
        <p>{stats.questions ? <>{copy.correct} — <strong className="report-ratio">{copy.ratio(stats.correct, stats.questions)}</strong>.</> : copy.noAnswers}</p>
      </section>
    </div>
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
    [copy.quiz, s.quiz && copy.ratio(s.quiz.correct, s.quiz.total)],
    [copy.retell, s.retell && <>{copy.ratio(s.retell.score, 100)} · {s.retell.missed.length
      ? <>{copy.missed} — {original(s.retell.missed)}</> : copy.complete}</>],
  ];
  return <dl lang={language} className="report-session-details">
    {items.map(([label, value]) => value !== false && value != null && <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}
