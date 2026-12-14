import { processes, skillsCopy } from "@/lib/literacy";
import type { Language, SkillScores } from "@/lib/types";

export function SkillBreakdown({ skills, language }: { skills?: SkillScores; language: Language }) {
  if (!skills || !processes.some(key => skills[key]?.total)) return null;
  const c = skillsCopy[language];
  const fixed = processes.reduce((sum, key) => sum + (skills[key]?.corrected || 0), 0);
  return <div className="skill-summary" lang={language}>
    <strong>{c.first}</strong>
    {processes.map(key => {
      const row = skills[key];
      if (!row?.total) return null;
      return <div className="skill-line" key={key}>
        <span>{c[key]}</span><b>{row.correct} / {row.total}</b>
        <div className="skill-track" aria-hidden="true">
          <i style={{ width: 100 * row.correct / row.total + "%" }} />
          <i style={{ width: 100 * row.corrected / row.total + "%" }} />
        </div>
      </div>;
    })}
    {fixed > 0 && <p><span className="skill-dot" /> {c.fixed} · {fixed}</p>}
  </div>;
}
