import { useState } from "react";
import { dayBefore, readingReport } from "@/lib/readingReport";
import type { ReadingSession } from "@/lib/types";

export function FamilyReadingReport({sessions}: {sessions: ReadingSession[]}) {
  const [period, setPeriod] = useState(30);
  const stats = readingReport(sessions, period ? dayBefore(new Date(),period-1) : "");
  const assessed = stats.matched + stats.practice;
  const metrics = [
    ["Слов прочитано", stats.words], ["Пропущено слов", stats.skipped], ["Дней с занятиями", stats.activeDays.size],
    ["Время чтения", stats.ms >= 60000 ? Math.floor(stats.ms/60000)+" мин "+Math.floor(stats.ms%60000/1000)+" сек" : stats.ms ? Math.max(1,Math.round(stats.ms/1000))+" сек" : "—"],
    ["Средняя скорость", stats.pace === null ? "—" : stats.pace+" сл/мин"], ["Дочитано книг",stats.books],
  ] as const;
  return <section className="card p-5 space-y-4" aria-label="Подробный отчёт о чтении">
    <h2 className="font-display text-lg font-bold">Чтение за период</h2>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Период отчёта">
      {[[7,"7 дней"],[30,"30 дней"],[0,"Всё время"]].map(([value,label]) =>
        <button className="bar-link" aria-pressed={period === value} key={value} onClick={() => setPeriod(Number(value))}>{label}</button>)}
    </div>
    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">{metrics.map(([label,value])=>
      <div key={label} className="rounded-xl bg-black/[.04] p-3 dark:bg-white/[.06]"><dt className="text-xs">{label}</dt><dd className="font-display font-bold">{value}</dd></div>)}</dl>
    <div><h3 className="font-bold">Проверка произношения</h3>
      <p>{assessed ? "Совпали с образцом: "+stats.matched+" из "+assessed+" оценённых попыток. Для повторения: "+stats.practice+"." : "За этот период пока нет оценённых попыток."}</p>
      {stats.unclear > 0 && <p>Не удалось уверенно оценить: {stats.unclear}.</p>}</div>
    <div><h3 className="font-bold">Понимание прочитанного</h3><p>{stats.questions ? "Правильных ответов: "+stats.correct+" из "+stats.questions+"." : "За этот период нет сохранённых ответов на вопросы по книгам."}</p></div>
    {stats.legacy && <p className="text-xs text-ink-soft">Время и слова из прежних занятий без дневной разбивки показаны по дате сохранения. Проверка звуков и подсчёт пропусков появились позднее.</p>}
  </section>;
}

export function SessionDetail({session:s}: {session: ReadingSession}) {
  const sound = s.pronunciation;
  return <div className="text-xs text-ink-soft space-y-1 mt-2">
    <p>{s.completed ? "Дочитано" : "Закладка"} · Страница {s.currentPage+1}{s.pageCount ? " из "+s.pageCount : ""}{!s.completed && (s.nextWord ? " · Следующее слово «"+s.nextWord+"»" : " · Позиция "+(s.currentWordIndex+1))}{s.positionPct !== undefined ? " · "+s.positionPct+"%" : ""}</p>
    {s.skippedWords !== undefined && <p>Пропущено слов: {s.skippedWords}</p>}
    {!!s.struggledWords?.length && <p>Слова для повторения: {s.struggledWords.join(", ")}</p>}
    <p>{sound ? "Произношение: совпало "+sound.matched+", повторить "+sound.practice+", без оценки "+sound.unclear+"." : "Произношение в этом занятии не проверялось."}</p>
    {!!sound?.practiceWords?.length && <p>Практика звуков: {sound.practiceWords.join(", ")}</p>}
    {s.quiz && <p>Вопросы по книге: {s.quiz.correct} из {s.quiz.total}.</p>}
  </div>;
}
