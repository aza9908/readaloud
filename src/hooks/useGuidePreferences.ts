import { createContext, useContext } from "react";
import { LANGUAGES, type Language } from "@/lib/types";

export const preferenceKey = "bookser.guide.preferences";
export interface Preferences { language: Language; spoken: boolean; effects: boolean; warmup: boolean; fastHighlight: boolean }

const defaults: Preferences = { language: "ru", spoken: true, effects: true, warmup: true, fastHighlight: false };
export function savedPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey) || "null");
    if (LANGUAGES.some(language => language.value === saved?.language)) {
      return { language: saved.language, spoken: saved.spoken !== false, effects: saved.effects !== false, warmup: saved.warmup !== false,
        fastHighlight: saved.fastHighlight === true };
    }
  } catch { /* Private browsing can disable local storage. */ }
  return defaults;
}

export const GuideSettingsContext = createContext({
  ...defaults,
  setLanguage: (_language: Language) => {},
  setSpoken: (_spoken: boolean) => {},
  setEffects: (_effects: boolean) => {},
  setWarmup: (_warmup: boolean) => {},
  setFastHighlight: (_enabled: boolean) => {},
});

export const useGuidePreferences = () => useContext(GuideSettingsContext);
