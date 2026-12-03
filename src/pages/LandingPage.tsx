import { useRef, useState } from "react";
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
import { APPLE_SIGN_IN, TELEGRAM_BOT_ID } from "@/lib/parentSignIn";

const labels = {
  ru: {
    hello: "Привет, я Шырақ!", initialQuestion: "Что мы будем делать?", listen: "Послушать Шырақа", pause: "Остановить озвучку", next: "Продолжить к входу",
    description: "Читай вслух книги по своему возрасту. Я помогу с трудными словами и порадуюсь вместе с тобой, когда ты соберёшь монетки.",
    transcript: "Прочитать вступление",
    parent: "Начнём с родителя", parentCopy: "Войди через Google, затем создай профиль читателя с именем и возрастом.",
    appCopy: "Открой семейную библиотеку, затем создай профиль читателя с именем и возрастом.", appStart: "Открыть библиотеку",
    google: "Войти через Google", apple: "Войти через Apple", telegram: "Войти через Telegram", guest: "Попробовать без входа", replay: "Послушать вступление",
    unavailable: "Озвучка пока недоступна. Вступление можно прочитать здесь.",
  },
  kk: {
    hello: "Сәлем, мен Шырақпын!", initialQuestion: "Не істейміз?", listen: "Шырақты тыңдау", pause: "Дыбысты тоқтату", next: "Кіруге өту",
    description: "Жасыңа сай кітаптарды дауыстап оқы. Мен қиын сөздерді айтуға көмектесемін. Оқыған сөздерің үшін тиын жинайсың.",
    transcript: "Кіріспені оқу",
    parent: "Алдымен ата-ана кіреді", parentCopy: "Google арқылы кіріп, оқырманның аты мен жасын көрсет.",
    appCopy: "Отбасылық кітапхананы ашып, оқырманның аты мен жасын көрсет.", appStart: "Кітапхананы ашу",
    google: "Google арқылы кіру", apple: "Apple арқылы кіру", telegram: "Telegram арқылы кіру", guest: "Кірмей байқап көру", replay: "Кіріспені тыңдау",
    unavailable: "Дыбыс әзірге қолжетімсіз. Кіріспені осы жерден оқи аласың.",
  },
  en: {
    hello: "Meet Shyraq", initialQuestion: "What will we do?", listen: "Listen to Shyraq", pause: "Stop audio", next: "Continue to sign-in",
    description: "Read books for your age aloud. I’ll help with tricky words and celebrate when you earn your coins.",
    transcript: "Read the introduction",
    parent: "Start with a parent", parentCopy: "Sign in with Google, then create a reader profile with a name and age.",
    appCopy: "Open your family library, then create a reader profile with a name and age.", appStart: "Open the library",
    google: "Sign in with Google", apple: "Sign in with Apple", telegram: "Sign in with Telegram", guest: "Try without signing in", replay: "Listen to the introduction",
    unavailable: "Audio is temporarily unavailable. You can read the introduction here.",
  },
};
const introKey = "bookser.guide.intro";

// Brand marks drawn to Apple's and Telegram's sign-in button guidelines.
function AppleMark() {
  return <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    <path d="M16.37 12.6c-.02-2.2 1.8-3.27 1.88-3.32-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.86-.76-1.47.02-2.83.86-3.59 2.17-1.53 2.66-.39 6.6 1.1 8.75.73 1.06 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.41 1.2-2.47-.03-.01-2.3-.88-2.3-3.5zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.31-.56.64-1.05 1.67-.92 2.66.97.08 1.96-.49 2.56-1.21z"/>
  </svg>;
}
function TelegramMark() {
  return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="#2AABEE"/>
    <path fill="#fff" d="M5.4 11.8l10.9-4.2c.5-.2 1 .1.8.9l-1.9 8.8c-.1.6-.5.8-1 .5l-2.8-2.1-1.4 1.3c-.2.2-.3.3-.6.3l.2-2.9 5.3-4.8c.2-.2-.1-.3-.4-.1l-6.5 4.1-2.8-.9c-.6-.2-.6-.6.2-.9z"/>
  </svg>;
}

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
  // Karaoke: the words light up one by one as Shyraq says them. Classes are toggled on the
  // spans directly, so the page does not re-render for every word.
  const caption = useRef<HTMLParagraphElement>(null);
  const [speaking, setSpeaking] = useState<"intro" | "introHelp" | null>(null);
  const showWord = (index: number | null) => {
    const box = caption.current;
    if (!box) return;
    box.querySelector(".word-narrated")?.classList.remove("word-narrated");
    box.querySelectorAll<HTMLElement>("[data-k]").forEach(span =>
      span.classList.toggle("word-said", index !== null && Number(span.dataset.k) < index));
    if (index !== null) box.querySelector(`[data-k="${index}"]`)?.classList.add("word-narrated");
  };
  async function say(line: "intro" | "introHelp") {
    voice.activate();
    setUnavailable(false);
    setSpeaking(line);
    const outcome = await voice.speak([{ language, line, follow: showWord }]);
    showWord(null);
    setSpeaking(current => current === line ? null : current);
    setUnavailable(outcome === "unavailable");
  }
  async function listen() {
    if (voice.playing) { voice.stop(); return; }
    await say("intro");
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
                voice.stop(); setSpeaking(null); setLanguage(option.value); setUnavailable(false); setAsked(false);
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
                void say("introHelp");
              }}>{c.initialQuestion}</button>
            </div>
            {speaking && <p ref={caption} className="guide-karaoke" aria-live="off" lang={language}>
              {lines[language][speaking].split(/\s+/).filter(Boolean).map((word, index) =>
                <span key={speaking + index} data-k={index}>{word} </span>)}
            </p>}
            {asked && !speaking && <p className="shyraq-intro-answer" role="status">{lines[language].introHelp}</p>}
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
                  <button className="world-primary" disabled={busy} onClick={() => void login("google")}>{c.google}<ArrowUpRight size={18} aria-hidden="true" /></button>
                  {APPLE_SIGN_IN && <button className="world-secondary sign-in-apple" disabled={busy} onClick={() => void login("apple")}>
                    <AppleMark />{c.apple}</button>}
                  {TELEGRAM_BOT_ID > 0 && <button className="world-secondary sign-in-telegram" disabled={busy} onClick={() => void login("telegram")}>
                    <TelegramMark />{c.telegram}</button>}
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
