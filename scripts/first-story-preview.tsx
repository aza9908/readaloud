import { useState } from "react";
import { createRoot } from "react-dom/client";
import { FirstStory, type StoryPages } from "@/components/FirstStory";
import { GuideSettingsContext, useGuidePreferences } from "@/hooks/useGuidePreferences";
import IntroStory from "@/shyrak/IntroStory";
import type { Language } from "@/lib/types";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/roboto-slab/700.css";
import "@fontsource/pt-serif/400.css";
import "@/shyrak/theme.css";
import "./first-story-preview.css";

// Only the three public folktales, compiled by build-first-story.mjs.
// No account, microphone, storage or analytics in this entry point.
declare const __PUBLIC_STORY_PAGES__: StoryPages;
declare const __STORY_ICON__: string;
function Preview() {
  const initial = new URLSearchParams(location.search).get("lang");
  const [language, setLanguage] = useState<Language>(initial === "kk" || initial === "en" ? initial : "ru");
  const [film, showFilm] = useState(location.hash !== "#stories");
  const defaults = useGuidePreferences();
  return <GuideSettingsContext.Provider value={{...defaults, language, setLanguage, spoken: true}}>
    {film ? <IntroStory onDone={() => showFilm(false)} /> :
      <FirstStory pages={__PUBLIC_STORY_PAGES__} language={language} setLanguage={setLanguage}
        logo={__STORY_ICON__} replay={() => showFilm(true)} />}
  </GuideSettingsContext.Provider>;
}
createRoot(document.getElementById("root")!).render(<Preview />);
