import { createContext, useContext, useState, type ReactNode } from "react";
import { Moon, Settings2, Volume2 } from "lucide-react";
import { LANGUAGES, type Language } from "@/lib/types";
import { CloseButton, RoomSheet } from "./RoomControls";
import { setDarkAppearance, useDarkAppearance } from "./ThemeToggle";

const key = "bookser.guide.preferences";
interface Preferences { language: Language; spoken: boolean; effects: boolean; warmup: boolean }

const defaults: Preferences = { language: "ru", spoken: true, effects: true, warmup: true };
function savedPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (LANGUAGES.some(language => language.value === saved?.language)) {
      return { language: saved.language, spoken: saved.spoken !== false, effects: saved.effects !== false, warmup: saved.warmup !== false };
    }
  } catch { /* Private browsing can disable local storage. */ }
  return defaults;
}

const GuideSettingsContext = createContext({
  ...defaults,
  setLanguage: (_language: Language) => {},
  setSpoken: (_spoken: boolean) => {},
  setEffects: (_effects: boolean) => {},
  setWarmup: (_warmup: boolean) => {},
});

export function GuidePreferences({ children }: { children: ReactNode }) {
  const [value, setValue] = useState(savedPreferences);
  function update(next: Preferences) {
    setValue(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Use this session. */ }
  }
  return (
    <GuideSettingsContext.Provider value={{
      ...value,
      setLanguage: language => update({ ...value, language }),
      setSpoken: spoken => update({ ...value, spoken }),
      setEffects: effects => update({ ...value, effects }),
      setWarmup: warmup => update({ ...value, warmup }),
    }}>
      {children}
    </GuideSettingsContext.Provider>
  );
}

export const useGuidePreferences = () => useContext(GuideSettingsContext);

const copy = {
  ru: { short: "Ещё", title: "Настройки помощника", language: "Язык Шырақа", spoken: "Голосовые подсказки при чтении", effects: "Звуковые эффекты", warmup: "Разминка с трудными словами перед книгой", dark: "Тёмная тема" },
  kk: { short: "Тағы", title: "Көмекші баптаулары", language: "Шырақтың тілі", spoken: "Оқу кезіндегі дауыстық кеңестер", effects: "Дыбыстық әсерлер", warmup: "Кітап алдында қиын сөздермен жаттығу", dark: "Қараңғы тақырып" },
  en: { short: "More", title: "Reading buddy settings", language: "Shyraq’s language", spoken: "Voice hints while reading", effects: "Sound effects", warmup: "Tricky-word warm-up before a book", dark: "Dark theme" },
};

export function GuideSettingsButton({ language }: { language?: keyof typeof copy } = {}) {
  const preferences = useGuidePreferences();
  const [open, setOpen] = useState(false);
  const dark = useDarkAppearance();
  // On the reading screen the menu follows the book's language.
  const labels = copy[language ?? preferences.language];
  return <>
    <button type="button" className="round-control guide-settings-button" aria-label={labels.title} title={labels.title} onClick={() => setOpen(true)}>
      <Settings2 size={22} aria-hidden="true" /><span className="guide-settings-label">{labels.short}</span>
    </button>
    {open && <RoomSheet title={labels.title} onClose={() => setOpen(false)} className="small-sheet guide-settings">
      <div className="sheet-heading">
        <h2>{labels.title}</h2>
        <CloseButton onClick={() => setOpen(false)} />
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
      <label className="guide-switch">
        <span><Moon size={17} aria-hidden="true" />{labels.dark}</span>
        <input type="checkbox" checked={dark} onChange={event => setDarkAppearance(event.target.checked)} />
      </label>
    </RoomSheet>}
  </>;
}
