import { BADGE_COPY, HOME, LIBRARY_COPY } from "@/lib/childCopy";
import type { BadgeDef } from "@/lib/badgeList";
import { BookserIcon } from "./BookserIcon";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";

export function ReadingMetrics({ books, time, pace, coins }: { books: number; time: string; pace: number; coins: number }) {
  const { language } = useGuidePreferences();
  const labels = LIBRARY_COPY[language];
  const entries = [
    { name: "book", value: books, label: labels.books },
    { name: "watch", value: time, label: labels.time },
    { name: "pace", value: pace, label: labels.pace },
    { name: "coins", value: coins, label: HOME[language].coins },
  ];
  return <dl lang={language} className="reading-metrics">{entries.map(({ name, value, label }) => (
    <div className="reading-metric" key={name} data-metric={name}>
      <BookserIcon value={name} size={54} />
      <dt>{label}</dt><dd>{value}</dd>
    </div>
  ))}</dl>;
}

export function AchievementBadge({ badge }: { badge: BadgeDef }) {
  const { language } = useGuidePreferences();
  const copy = BADGE_COPY[badge.id]?.[language];
  if (!copy) return null;
  return <div lang={language} className="achievement-badge">
    <span className="badge-setting"><BookserIcon value={badge.icon} size={42} /></span>
    <div><strong>{copy.title}</strong><p>{copy.goal}</p></div>
  </div>;
}
