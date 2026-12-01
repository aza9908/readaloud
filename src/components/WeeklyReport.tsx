/**
 * WeeklyReport — родительская карточка «что было за неделю».
 *
 * Это главный аргумент для платящего родителя: он платит не за игру ребёнка,
 * а за то, что видит прогресс. Показываем минуты, слова, динамику скорости и —
 * ключевое — слова, которые даются тяжело (их приложение уже детектирует во
 * время чтения). Ничего не выдумываем: если данных мало, честно об этом пишем.
 */

import { Check } from "lucide-react";
import { readingReport, dayBefore, reportDay } from "@/lib/readingReport";
import { useMemo } from "react";
import { Clock, BookOpen, Gauge, TrendingUp, TrendingDown, Minus } from "lucide-react";
import type { ChildProfile, ReadingSession } from "@/lib/types";

interface Props {
  profile: ChildProfile;
  sessions: ReadingSession[];
}

function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function WeeklyReport({ profile, sessions }: Props) {
  const now = Date.now();
  const today = new Date(now);
  const week = readingReport(sessions,dayBefore(today,6),reportDay(today));
  const previous = readingReport(sessions,dayBefore(today,13),dayBefore(today,7));
  const stats = { minutes: Math.round(week.ms/60000), words: week.words, books: week.books, wpmNow: week.pace ?? 0,
    wpmPrev: previous.pace ?? 0, activeDays: week.activeDays, sessionCount: week.sessions };

  // Топ трудных слов из копилки профиля.
  const hardWords = useMemo(() => {
    const h = profile.hardWords ?? {};
    return Object.entries(h)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([w]) => w);
  }, [profile.hardWords]);

  const wpmDelta = stats.wpmNow - stats.wpmPrev;
  const hasData = stats.sessionCount > 0;

  const last7 = Array.from({ length: 7 }).map((_, i) => {
    const d = new Date(now - (6 - i) * 86400000);
    return { label: ["П", "В", "С", "Ч", "П", "С", "В"][d.getDay() === 0 ? 6 : d.getDay() - 1], active: stats.activeDays.has(localDay(d)) };
  });

  return (
    <div className="card weekly-report p-5">
      <div className="report-section-heading">
        <h2>Отчёт за неделю</h2>
        <span className="report-reader-name">{profile.name}</span>
      </div>

      {!hasData ? (
        <p className="text-sm text-ink-soft dark:text-ink-faint">
          На этой неделе занятий пока не было. Как только {profile.name} почитает,
          здесь появится статистика: сколько времени, какие слова даются тяжело
          и как растёт скорость.
        </p>
      ) : (
        <>
          <div className="report-week-stats">
            <Metric icon={<Clock className="w-4 h-4" />} value={`${stats.minutes}`} unit="мин" label="Время чтения" tint="brand" />
            <Metric icon={<BookOpen className="w-4 h-4" />} value={`${stats.books}`} unit={plural(stats.books, "книга", "книги", "книг")} label="Дочитано" tint="green" />
            <Metric
              icon={<Gauge className="w-4 h-4" />}
              value={`${stats.wpmNow}`}
              unit="сл/мин"
              label="Скорость"
              tint="amber"
              delta={stats.wpmPrev > 0 ? wpmDelta : undefined}
            />
          </div>

          {/* мини-календарь недели */}
          <div className="flex items-center justify-between mb-4 px-1">
            {last7.map((d, i) => (
              <div key={i} className="flex flex-col items-center gap-1" aria-label={d.active ? "День с чтением" : "День без чтения"}>
                <span
                  className={`w-7 h-7 rounded-xl grid place-items-center text-xs font-bold ${
                    d.active
                      ? "bg-brand-500 text-white"
                      : "bg-black/[0.04] dark:bg-white/5 text-ink-faint"
                  }`}
                >
                  {d.active && <Check size={14} aria-hidden="true" />}
                </span>
                <span className="report-weekday">{d.label}</span>
              </div>
            ))}
          </div>

          {hardWords.length > 0 && (
            <div className="report-hard-words rounded-2xl bg-amber-400/10 border border-amber-400/25 p-3">
              <p className="text-sm font-bold text-ink dark:text-white mb-2">
                Слова, над которыми стоит поработать
              </p>
              <div className="flex flex-wrap gap-2">
                {hardWords.map((w) => (
                  <span
                    key={w}
                    className="rounded-full bg-white/70 dark:bg-white/10 px-3 py-1 text-sm font-bold text-amber-700 dark:text-amber-400"
                  >
                    {w}
                  </span>
                ))}
              </div>
              <p className="report-footnote">
                Эти слова потребовали нескольких попыток. Их можно прочитать вместе перед следующим занятием.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Metric({
  icon, value, unit, label, tint, delta,
}: {
  icon: React.ReactNode; value: string; unit: string; label: string;
  tint: "brand" | "green" | "amber"; delta?: number;
}) {
  return (
    <div className="weekly-metric" data-tone={tint}>
      <div className="weekly-metric-icon" aria-hidden="true">{icon}</div>
      <div className="weekly-metric-value">
        <span className="weekly-number">{value}</span>
        <span className="weekly-unit">{unit}</span>
      </div>
      {delta !== undefined && (
        <div className="weekly-change" aria-label="Изменение скорости за неделю">
          {delta > 0 ? <TrendingUp className="w-3 h-3" /> : delta < 0 ? <TrendingDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
          {delta > 0 ? `+${delta}` : delta}
        </div>
      )}
      <div className="weekly-label">{label}</div>
    </div>
  );
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}
