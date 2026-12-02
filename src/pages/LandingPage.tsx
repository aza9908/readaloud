import { useState } from "react";
import { ArrowRight, ArrowUpRight, BookOpen, Headphones, Pause, Volume2 } from "lucide-react";
import { bookserOrigin, transferLink } from "@/lib/appAddress";
import { useAuth } from "@/hooks/useAuth";
import { isNativeApp } from "@/lib/platform";
import { useGuideVoice } from "@/hooks/useGuideVoice";
import { ShyraqAvatar } from "@/components/ShyraqAvatar";
import { GuideSettingsButton, useGuidePreferences } from "@/components/GuidePreferences";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BookserWordmark } from "@/components/ReadingWorld";
import { LANGUAGES } from "@/lib/types";
import lines from "@/lib/guideLines.json";

const labels = {
  ru: {
    hello: "Привет, я Шырақ!", initialQuestion: "Что мы будем делать?", listen: "Послушать Шырақа", pause: "Остановить озвучку", next: "Продолжить к входу",
    description: "Читай вслух книги по своему возрасту. Я помогу с трудными словами и порадуюсь вместе с тобой, когда ты соберёшь монетки.",
    transcript: "Прочитать вступление",
    parent: "Начнём с родителя", parentCopy: "Войди через Google, затем создай профиль читателя с именем и возрастом.",
    appCopy: "Открой семейную библиотеку, затем создай профиль читателя с именем и возрастом.", appStart: "Открыть библиотеку",
    google: "Войти через Google", guest: "Попробовать без входа", replay: "Послушать вступление",
    unavailable: "Озвучка пока недоступна. Вступление можно прочитать здесь.",
  },
  kk: {
    hello: "Сәлем, мен Шырақпын!", initialQuestion: "Не істейміз?", listen: "Шырақты тыңдау", pause: "Дыбысты тоқтату", next: "Кіруге өту",
    description: "Жасыңа сай кітаптарды дауыстап оқы. Мен қиын сөздерді айтуға көмектесемін. Оқыған сөздерің үшін тиын жинайсың.",
    transcript: "Кіріспені оқу",
    parent: "Алдымен ата-ана кіреді", parentCopy: "Google арқылы кіріп, оқырманның аты мен жасын көрсет.",
    appCopy: "Отбасылық кітапхананы ашып, оқырманның аты мен жасын көрсет.", appStart: "Кітапхананы ашу",
    google: "Google арқылы кіру", guest: "Кірмей байқап көру", replay: "Кіріспені тыңдау",
    unavailable: "Дыбыс әзірге қолжетімсіз. Кіріспені осы жерден оқи аласың.",
  },
  en: {
    hello: "Meet Shyraq", initialQuestion: "What will we do?", listen: "Listen to Shyraq", pause: "Stop audio", next: "Continue to sign-in",
    description: "Read books for your age aloud. I’ll help with tricky words and celebrate when you earn your coins.",
    transcript: "Read the introduction",
    parent: "Start with a parent", parentCopy: "Sign in with Google, then create a reader profile with a name and age.",
    appCopy: "Open your family library, then create a reader profile with a name and age.", appStart: "Open the library",
    google: "Sign in with Google", guest: "Try without signing in", replay: "Listen to the introduction",
    unavailable: "Audio is temporarily unavailable. You can read the introduction here.",
  },
};
const introKey = "bookser.guide.intro";

export default function LandingPage() {
  const { login, loginAsGuest, busy, error } = useAuth();
  const { language, setLanguage } = useGuidePreferences();
  const voice = useGuideVoice();
  const [intro, setIntro] = useState(() => {
    try { return localStorage.getItem(introKey) !== "seen"; } catch { return true; }
  });
  const [unavailable, setUnavailable] = useState(false);
  const [asked, setAsked] = useState(false);
  const c = labels[language];

  function next() {
    voice.stop();
    setIntro(false);
    try { localStorage.setItem(introKey, "seen"); } catch { /* This visit can still continue. */ }
  }
  async function listen(line: "intro" | "introHelp" = "intro") {
    if (voice.playing) { voice.stop(); return; }
    voice.activate();
    setUnavailable(false);
    setUnavailable(await voice.speak([{ language, line }]) === "unavailable");
  }

  return (
    <div className="world-shell welcome-shell guide-welcome">
      <header className="world-bar">
        <BookserWordmark />
        <div className="bar-actions"><GuideSettingsButton /><ThemeToggle /></div>
      </header>
      <main className="guide-landing" aria-labelledby="welcome-title" lang={language}>
        <div className="guide-landing-art" aria-hidden="true">
          <span className="guide-orbit guide-orbit-one" />
          <span className="guide-orbit guide-orbit-two" />
          <BookOpen className="guide-art-book" size={40} strokeWidth={1.65} />
          <ShyraqAvatar subscribeVoiceLevel={voice.subscribeVoiceLevel} playing={voice.playing} mood={asked ? "encourage" : "hello"} />
          <span className="guide-art-audio"><Headphones size={25} strokeWidth={1.8} /></span>
        </div>
        <section className="guide-landing-copy">
          {intro && <div className="guide-landing-languages language-choices" role="group" aria-label="Язык вступления">
            {LANGUAGES.map(option => <button key={option.value} type="button" lang={option.value}
              aria-pressed={language === option.value} onClick={() => {
                voice.stop(); setLanguage(option.value); setUnavailable(false); setAsked(false);
              }}>
              {option.label}
            </button>)}
          </div>}
          <h1 id="welcome-title">{intro ? c.hello : c.parent}</h1>
          <p>{intro ? c.description : isNativeApp ? c.appCopy : c.parentCopy}</p>
          {intro ? <>
            <div className="guide-welcome-buttons">
              <button type="button" className="world-secondary" onClick={() => void listen()}>
                {voice.playing ? <Pause size={19} aria-hidden="true" /> : <Volume2 size={19} aria-hidden="true" />}
                {voice.playing ? c.pause : c.listen}
              </button>
              <button type="button" className="world-primary" onClick={next}>{c.next}<ArrowRight size={18} aria-hidden="true" /></button>
            </div>
            <div className="shyraq-options">
              <button type="button" aria-pressed={asked} onClick={() => {
                setAsked(true);
                voice.activate();
                setUnavailable(false);
                void voice.speak([{ language, line: "introHelp" }]).then(status => setUnavailable(status === "unavailable"));
              }}>{c.initialQuestion}</button>
            </div>
            {asked && <p className="shyraq-intro-answer" role="status">{lines[language].introHelp}</p>}
            <details className="guide-transcript">
              <summary>{c.transcript}</summary>
              <p>{lines[language].intro}</p>
            </details>
            {unavailable && <p className="guide-audio-note" role="status">{c.unavailable}</p>}
          </> : <>
            <div className="guide-welcome-buttons" aria-busy={busy}>
              {/* Google блокирует свою страницу входа во встроенном WebView. */}
              {isNativeApp
                ? <button className="world-primary" disabled={busy} onClick={() => void loginAsGuest()}>{c.appStart}<ArrowRight size={18} aria-hidden="true" /></button>
                : <>
                  <button className="world-primary" disabled={busy} onClick={() => void login()}>{c.google}<ArrowUpRight size={18} aria-hidden="true" /></button>
                  <button className="world-secondary" disabled={busy} onClick={() => void loginAsGuest()}>{c.guest}</button>
                </>}
            </div>
            <button type="button" className="bar-link guide-replay" onClick={() => setIntro(true)}><Volume2 size={16} aria-hidden="true" />{c.replay}</button>
            {window.location.origin === bookserOrigin && <a className="bar-link underline" href={transferLink(location.pathname + location.search)}>Перенести гостевую библиотеку</a>}
            {error && <p className="welcome-error" role="alert">{error}</p>}
          </>}
        </section>
      </main>
      <span className="sr-only" data-reading-room-edition>Bookser</span>
    </div>
  );
}
