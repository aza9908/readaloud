/**
 * «Успехи»: totals, the reading week as a row of flames, and every badge with a bar toward it.
 */
import { useSearch } from "wouter";
import { Check, Flame } from "lucide-react";
import { badgeProgress, dayKey, readingWeek } from "@/lib/childHome";
import { BADGE_COPY, BADGE_ICON, PROGRESS, unitCount, WEEKDAYS } from "@/lib/childCopy";
import { ChildBar, ChildSkeleton, ChildTabBar, ReaderUnavailable, useReader } from "@/components/ChildShell";
import { ShyraqSays } from "@/components/ShyraqSays";
import { BookserIcon } from "@/components/BookserIcon";
import { RewardSheet, useRewardMoment } from "@/components/RewardSheet";
import { useGuidePreferences } from "@/components/GuidePreferences";

export default function ProgressPage() {
  const profileId = new URLSearchParams(useSearch()).get("profile") ?? "";
  const { profile, sessions, achievements, unavailable } = useReader(profileId);
  const { language } = useGuidePreferences();
  const c = PROGRESS[language] ?? PROGRESS.ru;
  const [reward, closeReward] = useRewardMoment(profile, achievements, language);
  if (unavailable) return <ReaderUnavailable />;
  if (!profile || !sessions || !achievements) return <ChildSkeleton cards={3} />;
  const now = new Date();
  const week = readingWeek(sessions, profile, now);
  const progress = badgeProgress(profile, sessions, achievements);
  const earned = progress.filter(p => p.earned).length;
  const locale = language === "kk" ? "kk" : language === "en" ? "en" : "ru";
  const totals = [
    { art: "book", value: (profile.totalWords ?? 0).toLocaleString(locale), label: c.words },
    { art: "star", value: profile.booksCompleted ?? 0, label: c.books },
    { art: "watch", value: Math.round((profile.totalMs ?? 0) / 60000), label: c.minutes },
    { art: "coins", value: (profile.coins ?? 0).toLocaleString(locale), label: c.coins },
  ];
  const daysRead = week.filter(d => d.read).length;
  const todayKey = dayKey(now);

  return <main lang={language} className="world-shell child-shell progress-shell">
    <ChildBar profile={profile} sessions={sessions} />
    <ShyraqSays id="progress-title" title={c.title} mood="celebrate"><p className="home-line">{c.lead}</p></ShyraqSays>

    <dl className="kid-stats">
      {totals.map(t => <div key={t.label} className="kid-card kid-stat">
        <BookserIcon value={t.art} size={48} />
        <dt>{t.label}</dt><dd>{t.value}</dd>
      </div>)}
    </dl>

    <section className="kid-card week-card" aria-labelledby="week-title">
      <h2 id="week-title" className="kid-card-title">{c.week}</h2>
      <p className="kid-card-meta">{c.weekRead(daysRead)}</p>
      <ol className="week-calendar">
        {week.map(d => <li key={d.key} data-read={d.read || undefined} data-today={d.key === todayKey || undefined}>
          <span className="week-day">{(WEEKDAYS[language] ?? WEEKDAYS.ru)[d.weekday]}</span>
          <span className="week-mark" aria-hidden="true">{d.read ? <Flame size={22} strokeWidth={2.4} fill="currentColor" /> : null}</span>
          <span className="sr-only">{d.read ? c.read : c.missed}{d.key === todayKey ? `, ${c.today}` : ""}</span>
        </li>)}
      </ol>
    </section>

    <section aria-labelledby="badges-title">
      <div className="section-heading">
        <h2 id="badges-title">{c.badges}</h2>
        <p>{c.of(String(earned), String(progress.length))}</p>
      </div>
      <ul className="badge-grid">
        {progress.map(p => {
          const copy = BADGE_COPY[p.id]?.[language] ?? BADGE_COPY[p.id]?.ru;
          const share = Math.round(p.value / p.target * 100);
          return <li key={p.id} className="kid-card badge-tile" data-earned={p.earned || undefined}>
            <span className="badge-art"><BookserIcon value={BADGE_ICON[p.id] ?? "star"} size={64} />
              {p.earned && <span className="badge-check" aria-hidden="true"><Check size={16} strokeWidth={3.2} /></span>}</span>
            <strong>{copy?.title}</strong>
            <span className="kid-card-meta">{copy?.goal}</span>
            {p.earned ? <span className="pill-tag pill-good">{c.earned}</span> : <>
              <span className="kid-meter" role="progressbar" aria-valuemin={0} aria-valuemax={p.target} aria-valuenow={p.value}
                aria-label={copy?.title}><i style={{ width: `${Math.max(share, 3)}%` }} /></span>
              <span className="badge-count">{p.value} / {unitCount(language, p.unit, p.target)}</span>
            </>}
          </li>;
        })}
      </ul>
    </section>
    <ChildTabBar profileId={profile.id} current="progress" />
    <RewardSheet reward={reward} onClose={closeReward} />
  </main>;
}
