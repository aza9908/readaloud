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

// Reuse the film and the app’s navigation guide. The reader stays outside the preview.
declare const __STORY_ICON__: string;
function Preview() {
  const initial = new URLSearchParams(location.search).get("lang");
  const [language, setLanguage] = useState<Language>(initial === "kk" || initial === "en" ? initial : "ru");
  const [film, showFilm] = useState(!["#stories", "#guide"].includes(location.hash));
  const defaults = useGuidePreferences();
  return <GuideSettingsContext.Provider value={{...defaults, language, setLanguage, spoken: true}}>
    {film ? <IntroStory onDone={() => showFilm(false)} /> :
      <FirstStory language={language} setLanguage={setLanguage}
        logo={__STORY_ICON__} onContinue={() => location.assign("/?lang=" + language)} replay={() => showFilm(true)} />}
  </GuideSettingsContext.Provider>;
}
createRoot(document.getElementById("root")!).render(<Preview />);
