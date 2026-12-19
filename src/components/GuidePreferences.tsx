import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { Moon, Settings2, Volume2 } from "lucide-react";
import { isIOSApp } from "@/lib/platform";
import { reviewSession, stopReviewLabel } from "@/lib/reviewSession";
import { LANGUAGES } from "@/lib/types";
import { CloseButton, RoomSheet } from "./RoomControls";
import { setDarkAppearance, useDarkAppearance } from "./ThemeToggle";
import { GUIDE_SETTINGS_COPY } from "@/lib/readerCopy";
import { GuideSettingsContext, preferenceKey, savedPreferences, useGuidePreferences, type Preferences } from "@/hooks/useGuidePreferences";
export { useGuidePreferences };

export function GuidePreferences({ children }: { children: ReactNode }) {
  const [value, setValue] = useState(savedPreferences);
  useLayoutEffect(() => {
    document.documentElement.lang = value.language;
  }, [value.language]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === preferenceKey) setValue(savedPreferences());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  function update(next: Preferences) {
    setValue(next);
    try { localStorage.setItem(preferenceKey, JSON.stringify(next)); } catch { /* Use this session. */ }
  }
  return (
    <GuideSettingsContext.Provider value={{
      ...value,
      setLanguage: language => update({ ...value, language }),
      setSpoken: spoken => update({ ...value, spoken }),
      setEffects: effects => update({ ...value, effects }),
      setWarmup: warmup => update({ ...value, warmup }),
      setFastHighlight: fastHighlight => update({ ...value, fastHighlight }),
    }}>
      {children}
    </GuideSettingsContext.Provider>
  );
}

const copy = GUIDE_SETTINGS_COPY;

export function GuideSettingsButton({ allowFast, practice, inMenu }: { inMenu?: boolean; allowFast?: boolean; practice?: { label: string; open: () => void } } = {}) {
  const preferences = useGuidePreferences();
  const [open, setOpen] = useState(false);
  const dark = useDarkAppearance();
  const labels = copy[preferences.language];
  return <>
    <button type="button" className="round-control guide-settings-button" aria-label={labels.title} title={labels.title} onClick={() => setOpen(true)}>
      <Settings2 size={22} aria-hidden="true" /><span className="guide-settings-label">{inMenu ? labels.settings : labels.short}</span>
    </button>
    {open && <RoomSheet title={labels.title} onClose={() => setOpen(false)} className="small-sheet guide-settings">
      <div className="sheet-heading">
        <h2>{labels.title}</h2>
        <CloseButton label={labels.close} onClick={() => setOpen(false)} />
      </div>
      <div className="guide-setting-row">
        <p>{labels.language}</p>
        <div className="language-choices" role="group" aria-label={labels.language}>
          {LANGUAGES.map(option => <button type="button" key={option.value} lang={option.value}
            aria-pressed={preferences.language === option.value} onClick={() => preferences.setLanguage(option.value)}>
            {option.label}
          </button>)}
        </div>
      </div>
      <label className="guide-switch">
        <span><Volume2 size={17} aria-hidden="true" />{labels.spoken}</span>
        <input type="checkbox" checked={preferences.spoken} onChange={event => preferences.setSpoken(event.target.checked)} />
      </label>
      <label className="guide-switch">
        <span>{labels.effects}</span>
        <input type="checkbox" checked={preferences.effects} onChange={event => preferences.setEffects(event.target.checked)} />
      </label>
      <label className="guide-switch">
        <span>{labels.warmup}</span>
        <input type="checkbox" checked={preferences.warmup} onChange={event => preferences.setWarmup(event.target.checked)} />
      </label>
      {allowFast && <label className="guide-switch">
        <span>{labels.fastHighlight}</span>
        <input type="checkbox" checked={preferences.fastHighlight} onChange={event => preferences.setFastHighlight(event.target.checked)} />
      </label>}
      <label className="guide-switch">
        <span><Moon size={17} aria-hidden="true" />{labels.dark}</span>
        <input type="checkbox" checked={dark} onChange={event => setDarkAppearance(event.target.checked)} />
      </label>
      {practice && <button type="button" className="btn-ghost w-full study-mode"
        onClick={() => { setOpen(false); practice.open(); }}>{practice.label}</button>}
      {isIOSApp && reviewSession() && <button type="button" className="btn-ghost w-full mt-3"
        onClick={() => window.dispatchEvent(new Event("bookser:end-review"))}>{stopReviewLabel[preferences.language]}</button>}
    </RoomSheet>}
  </>;
}
