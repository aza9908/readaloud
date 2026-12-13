/**
 * ReaderSettingsCard — a parent's switch for how this child's reading page looks on this device.
 * Long words split into syllables with hyphens («при-бе-жа-ла») are on by default for a child of
 * 6–7 and off for older children; the parent can turn them on or off for each child.
 */
import { useEffect, useState } from "react";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { REPORT_COPY } from "@/lib/reportCopy";
import { Type } from "lucide-react";
import { setSyllablesEnabled, syllableChoice, syllablesDefault, syllablesEnabled } from "@/lib/readerSettings";

function store(): Storage | undefined {
  try { return localStorage; } catch { return undefined; }
}

export function ReaderSettingsCard({ profileId, age, name }: { profileId: string; age: number; name?: string }) {
  const { language } = useGuidePreferences();
  const copy = REPORT_COPY[language];
  const [on, setOn] = useState(() => syllablesEnabled(store(), profileId, age));
  useEffect(() => setOn(syllablesEnabled(store(), profileId, age)), [profileId, age]);
  function change(next: boolean) {
    setSyllablesEnabled(store(), profileId, next);
    setOn(next);
  }
  const byDefault = syllablesDefault(age) ? copy.young : copy.older;
  const changed = syllableChoice(store(), profileId) !== null;
  return <section lang={language} className="card p-4 reader-settings-card" aria-labelledby="reader-settings-title">
    <p id="reader-settings-title" className="font-display font-bold text-ink dark:text-white mb-2">
      <Type className="section-symbol" aria-hidden="true" /> {copy.device}
    </p>
    <label className="reader-settings-row">
      <input type="checkbox" role="switch" checked={on} onChange={event => change(event.target.checked)} />
      <span>
        <strong>{copy.syllables}</strong>
        <small>{copy.example} {name && <bdi>{name} · </bdi>}{on ? copy.on : copy.off} · {changed ? copy.custom : byDefault}</small>
      </span>
    </label>
  </section>;
}
