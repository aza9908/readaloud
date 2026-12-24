import { useState } from "react";
import { createRoot } from "react-dom/client";
import { FirstStory } from "@/components/FirstStory";
import { GuideSettingsContext, useGuidePreferences } from "@/hooks/useGuidePreferences";
import IntroStory from "@/shyrak/IntroStory";
import type { Language } from "@/lib/types";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/roboto-slab/700.css";
import "@fontsource/inter/800.css";
import "@/shyrak/theme.css";
import "./first-story-preview.css";

// A single sample per story. No catalogue or full reader.
// Optional microphone practice uses only the local model. No accounts or analytics.
declare const __STORY_ICON__: string;
function Preview() {
  const initial = new URLSearchParams(location.search).get("lang");
  const [language, setLanguage] = useState<Language>(initial === "kk" || initial === "en" ? initial : "ru");
  const [film, showFilm] = useState(location.hash !== "#stories");
  const defaults = useGuidePreferences();
  return <GuideSettingsContext.Provider value={{...defaults, language, setLanguage, spoken: true}}>
    {film ? <IntroStory onDone={() => showFilm(false)} /> :
      <FirstStory language={language} setLanguage={setLanguage}
        logo={__STORY_ICON__} replay={() => showFilm(true)} />}
  </GuideSettingsContext.Provider>;
}
createRoot(document.getElementById("root")!).render(<Preview />);
