import type { ReadingSession } from "./types";

export function reportDay(date: Date): string {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
}
export function dayBefore(today: Date, days: number) {
  const d = new Date(today); d.setDate(d.getDate()-days); return reportDay(d);
}

export function readingReport(sessions: ReadingSession[], from = "", until = "9999") {
  const inPeriod = (day: string) => day >= from && day <= until;
  const result = { words:0, ms:0, skipped:0, matched:0, practice:0, unclear:0, correct:0, questions:0, books:0, sessions:0, legacy:false, activeDays:new Set<string>() };
  for (const session of sessions) {
    const last = reportDay(new Date(session.updatedAt || session.startedAt));
    let recordedWords=0, recordedMs=0, active=false;
    for (const [day, log] of Object.entries(session.days || {})) {
      recordedWords += log.words || 0; recordedMs += log.ms || 0;
      if (!inPeriod(day)) continue;
      result.words += log.words || 0; result.ms += log.ms || 0; result.skipped += log.skipped || 0;
      result.matched += log.matched || 0; result.practice += log.practice || 0; result.unclear += log.unclear || 0;
      if (Object.values(log).some(v => v > 0)) { active=true; result.activeDays.add(day); }
    }
    const oldDay=session.legacyDay || last;
    const oldWords=Math.max(0,session.wordsRead-recordedWords), oldMs=Math.max(0,session.durationMs-recordedMs);
    if (inPeriod(oldDay) && (oldWords || oldMs)) {
      result.words+=oldWords; result.ms+=oldMs; result.legacy=true; result.activeDays.add(oldDay); active=true;
    }
    if (inPeriod(last) && session.completed) {
      result.books++; active=true;
      if (session.quiz) { result.correct+=session.quiz.correct; result.questions+=session.quiz.total; }
    }
    if (active) result.sessions++;
  }
  return { ...result, pace: result.ms > 3000 ? Math.round(result.words*60000/result.ms) : null };
}
