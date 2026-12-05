import { useState } from "react";
import { dayBefore, readingReport } from "@/lib/readingReport";
import type { ReadingSession } from "@/lib/types";

const periods = [{value:7,label:"7 дней"}, {value:30,label:"30 дней"}, {value:0,label:"Всё время"}];
const number = new Intl.NumberFormat("ru-RU");

function duration(ms: number) {
  const total = Math.round(ms / 1000);
  if (!total) return ms ? "< 1 сек" : "0 мин";
  const minutes = Math.floor(total / 60), seconds = total % 60;
  return [minutes && minutes + " мин", seconds && seconds + " сек"].filter(Boolean).join(" ");
}

export function FamilyReadingReport({sessions}: {sessions: ReadingSession[]}) {
  const [period, setPeriod] = useState(30);
  const stats = readingReport(sessions, period ? dayBefore(new Date(),period-1) : "");
  const assessed = stats.matched + stats.practice;
  const metrics = [
    ["Слов прочитано", number.format(stats.words)], ["Пропущено слов", number.format(stats.skipped)], ["Дней с занятиями", number.format(stats.activeDays.size)],
    ["Время чтения", duration(stats.ms)], ["Средняя скорость", stats.pace === null ? "—" : stats.pace + " сл/мин"], ["Дочитано книг", number.format(stats.books)],
  ];
  return <section className="card family-reading-report" aria-label="Подробный отчёт о чтении">
    <div className="report-section-heading">
      <h2>Чтение за период</h2>
      <div className="report-period" role="group" aria-label="Период отчёта">
        {periods.map(({value,label}) => <button aria-pressed={period === value} key={value} onClick={() => setPeriod(value)}>{label}</button>)}
      </div>
    </div>
    <dl className="report-figures">{metrics.map(([label,value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <div className="report-notes">
      <section><h3>Проверка произношения</h3>
        <p>{assessed ? <>Совпадений с образцом — <strong className="report-ratio">{stats.matched} из {assessed}</strong>.</> : "За этот период пока нет оценённых попыток."}</p>
        {stats.practice > 0 && <p>Попыток для повторения — {stats.practice}.</p>}
        {stats.unclear > 0 && <p>Записей без уверенной оценки — {stats.unclear}.</p>}
      </section>
      <section><h3>Понимание прочитанного</h3>
        <p>{stats.questions ? <>Верных ответов — <strong className="report-ratio">{stats.correct} из {stats.questions}</strong>.</> : "За этот период нет сохранённых ответов на вопросы по книгам."}</p>
      </section>
    </div>
    {stats.legacy && <p className="report-footnote">Прежние занятия без дневной разбивки учтены по дате сохранения. Данные о звуках и пропусках доступны для новых занятий.</p>}
  </section>;
}

export function SessionDetail({session:s}: {session: ReadingSession}) {
  const sound = s.pronunciation;
  const page = (s.currentPage+1) + (s.pageCount ? " из " + s.pageCount : "");
  const rows = [
    [s.completed ? "Дочитано" : "Закладка", "Страница " + page + (s.positionPct !== undefined ? " · " + s.positionPct + "%" : "")],
    !s.completed && ["Место в тексте", s.nextWord ? "Следующее слово «" + s.nextWord + "»" : "Позиция " + (s.currentWordIndex+1)],
    s.skippedWords !== undefined && ["Пропущено слов", s.skippedWords],
    !!s.struggledWords?.length && ["Слова для повторения", s.struggledWords.join(", ")],
    ["Произношение", sound ? "Совпало " + sound.matched + ", для повторения " + sound.practice + ", без оценки " + sound.unclear : "В этом занятии звуки не проверялись."],
    !!sound?.practiceWords?.length && ["Практика звуков", sound.practiceWords.join(", ")],
    s.quiz && ["Вопросы по книге", s.quiz.correct + " из " + s.quiz.total],
    s.retell && ["Пересказ", s.retell.score + " из 100" + (s.retell.missed.length ? ". Не прозвучало: " + s.retell.missed.join("; ") : ". Главное рассказано")],
  ];
  return <dl className="report-session-details">{rows.map(row => Array.isArray(row) && <div key={row[0]}><dt>{row[0]}</dt><dd>{row[1]}</dd></div>)}</dl>;
}
