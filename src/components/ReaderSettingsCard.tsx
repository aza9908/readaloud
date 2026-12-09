/**
 * ReaderSettingsCard — a parent's switch for how this child's reading page looks on this device.
 * Syllables in long words are on by default for 4-5 and 6-7 books; a parent can turn them off.
 */
import { useEffect, useState } from "react";
import { Type } from "lucide-react";
import { setSyllablesEnabled, syllablesEnabled } from "@/lib/readerSettings";

function store(): Storage | undefined {
  try { return localStorage; } catch { return undefined; }
}

export function ReaderSettingsCard({ profileId }: { profileId: string }) {
  const [on, setOn] = useState(() => syllablesEnabled(store(), profileId));
  useEffect(() => setOn(syllablesEnabled(store(), profileId)), [profileId]);
  function change(next: boolean) {
    setSyllablesEnabled(store(), profileId, next);
    setOn(next);
  }
  return <section className="card p-4 reader-settings-card" aria-labelledby="reader-settings-title">
    <p id="reader-settings-title" className="font-display font-bold text-ink dark:text-white mb-2">
      <Type className="section-symbol" aria-hidden="true" /> Чтение на этом устройстве
    </p>
    <label className="reader-settings-row">
      <input type="checkbox" role="switch" checked={on} onChange={event => change(event.target.checked)} />
      <span>
        <strong>Длинные слова по слогам</strong>
        <small>В книгах для 4–5 и 6–7 лет слова из трёх слогов и длиннее показаны по слогам разными цветами. Сейчас {on ? "включено" : "выключено"}.</small>
      </span>
    </label>
  </section>;
}
