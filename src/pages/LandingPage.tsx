import { PROFILE_COPY } from "@/lib/profileCopy";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GUIDE_SETTINGS_COPY } from "@/lib/readerCopy";
import { ArrowRight, Pause, Volume2 } from "lucide-react";
import { bookserOrigin, transferLink } from "@/lib/appAddress";
import type { useAuth } from "@/hooks/useAuth";
import { prepareWebSignIn } from "@/lib/firebase";
import { isNativeApp } from "@/lib/platform";
import { useGuideVoice } from "@/hooks/useGuideVoice";
import { ShyraqAvatar } from "@/components/ShyraqAvatar";
import { GuideSettingsButton, useGuidePreferences } from "@/components/GuidePreferences";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BookserWordmark } from "@/components/ReadingWorld";
import { LANGUAGES } from "@/lib/types";
import lines from "@/lib/guideLines.json";
import { bubblePhrases } from "@/lib/shyraqLines";
import { APPLE_SIGN_IN, providerOrder, TELEGRAM_BOT_ID } from "@/lib/parentSignIn";
import { Bookser } from "@/shyrak/Bookser";
import { LandingHero, LandingMore } from "@/components/LandingHero";
import { LANDING } from "@/lib/landingCopy";

const labels = {
  ru: {
    hello: "Привет, я Bookser!", initialQuestion: "Что мы будем делать?", listen: "Послушать Bookser", pause: "Остановить озвучку", next: "Продолжить к входу",
    transcript: "Прочитать вступление",
    parent: "Начнём с родителя", parentCopy: "Войди через Google, затем создай профиль читателя с именем и возрастом.",
    parentCopyApple: "Войди через Apple или Google, затем создай профиль читателя с именем и возрастом.",
    appCopy: "Открой семейную библиотеку, затем создай профиль читателя с именем и возрастом.", appStart: "Открыть библиотеку",
    google: "Войти через Google", apple: "Войти через Apple", or: "или", telegram: "Войти через Telegram", guest: "Попробовать без входа", replay: "Послушать вступление",
    unavailable: "Озвучка пока недоступна. Вступление можно прочитать здесь.",
    signingIn: "Входим…", signingInHint: "Bookser открывает вашу семейную библиотеку",
  },
  kk: {
    hello: "Сәлем, менің атым Bookser!", initialQuestion: "Не істейміз?", listen: "Bookser-ді тыңдау", pause: "Дыбысты тоқтату", next: "Кіруге өту",
    transcript: "Кіріспені оқу",
    parent: "Алдымен ата-ана кіреді", parentCopy: "Google арқылы кіріп, оқырманның аты мен жасын көрсет.",
    parentCopyApple: "Apple немесе Google арқылы кіріп, оқырманның аты мен жасын көрсет.",
    appCopy: "Отбасылық кітапхананы ашып, оқырманның аты мен жасын көрсет.", appStart: "Кітапхананы ашу",
    google: "Google арқылы кіру", apple: "Apple арқылы кіру", or: "немесе", telegram: "Telegram арқылы кіру", guest: "Кірмей байқап көру", replay: "Кіріспені тыңдау",
    unavailable: "Дыбыс әзірге қолжетімсіз. Кіріспені осы жерден оқи аласың.",
    signingIn: "Кіріп жатырмыз…", signingInHint: "Bookser отбасылық кітапханаңызды ашып жатыр",
  },
  en: {
    hello: "Meet Bookser", initialQuestion: "What will we do?", listen: "Listen to Bookser", pause: "Stop audio", next: "Continue to sign-in",
    transcript: "Read the introduction",
    parent: "Start with a parent", parentCopy: "Sign in with Google, then create a reader profile with a name and age.",
    parentCopyApple: "Sign in with Apple or Google, then create a reader profile with a name and age.",
    appCopy: "Open your family library, then create a reader profile with a name and age.", appStart: "Open the library",
    google: "Sign in with Google", apple: "Sign in with Apple", or: "or", telegram: "Sign in with Telegram", guest: "Try without signing in", replay: "Listen to the introduction",
    unavailable: "Audio is temporarily unavailable. You can read the introduction here.",
    signingIn: "Signing you in…", signingInHint: "Bookser is opening your family library",
  },
};
const introKey = "bookser.guide.intro";


// Little sparks around Shyraq: flat, original, decorative.
function Sparks() {
  return <svg className="guide-sparks" viewBox="0 0 200 160" aria-hidden="true" focusable="false">
    <path d="M26 44c2 8 4 10 12 12-8 2-10 4-12 12-2-8-4-10-12-12 8-2 10-4 12-12Z" />
    <path d="M176 22c1.5 6 3 7.5 9 9-6 1.5-7.5 3-9 9-1.5-6-3-7.5-9-9 6-1.5 7.5-3 9-9Z" />
    <circle cx="168" cy="104" r="4.5" /><circle cx="40" cy="112" r="3" />
  </svg>;
}

// Brand marks drawn to Apple's and Telegram's sign-in button guidelines.
function AppleMark() {
  return <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    <path d="M16.37 12.6c-.02-2.2 1.8-3.27 1.88-3.32-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.86-.76-1.47.02-2.83.86-3.59 2.17-1.53 2.66-.39 6.6 1.1 8.75.73 1.06 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.41 1.2-2.47-.03-.01-2.3-.88-2.3-3.5zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.31-.56.64-1.05 1.67-.92 2.66.97.08 1.96-.49 2.56-1.21z"/>
  </svg>;
}
function GoogleMark() {
  return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.81z"/>
    <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24z"/>
    <path fill="#FBBC05" d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4.01-3.1z"/>
    <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4.01 3.1C6.23 6.88 8.88 4.77 12 4.77z"/>
  </svg>;
}
function TelegramMark() {
  return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="#2AABEE"/>
    <path fill="#fff" d="M5.4 11.8l10.9-4.2c.5-.2 1 .1.8.9l-1.9 8.8c-.1.6-.5.8-1 .5l-2.8-2.1-1.4 1.3c-.2.2-.3.3-.6.3l.2-2.9 5.3-4.8c.2-.2-.1-.3-.4-.1l-6.5 4.1-2.8-.9c-.6-.2-.6-.6.2-.9z"/>
  </svg>;
}

export default function LandingPage({ auth }: { auth: ReturnType<typeof useAuth> }) {
  const { login, loginAsGuest, error } = auth;
  // A second sign-in must not replace a session being restored.
  const busy = auth.loading || auth.busy;
  /** «Войти через Apple» / «Войти через Google» at one size (Apple HIG, Google branding), Apple black, Google white. */
  const providerButton = (provider: "apple" | "google", primary = false) => provider === "apple"
    ? <button key="apple" className="sign-in-provider sign-in-apple" data-primary={primary || undefined} disabled={busy} onClick={() => void login("apple")}><AppleMark />{c.apple}</button>
    : <button key="google" className="sign-in-provider sign-in-google" data-primary={primary || undefined} disabled={busy} onClick={() => void login("google")}><GoogleMark />{c.google}</button>;
  const { language, setLanguage, effects, spoken } = useGuidePreferences();
  const voice = useGuideVoice();
  const [intro, setIntro] = useState(() => {
    try { return localStorage.getItem(introKey) !== "seen"; } catch { return true; }
  });
  useEffect(() => { if (!intro) prepareWebSignIn(); }, [intro]);
  const [unavailable, setUnavailable] = useState(false);
  const [asked, setAsked] = useState(false);
  const c = labels[language];

  function next() {
    stopVoice();
    setIntro(false);
    try { localStorage.setItem(introKey, "seen"); } catch { /* This visit can still continue. */ }
  }
  // Karaoke: the words light up one by one as Shyraq says them. Classes are toggled on the
  // spans directly, so the page does not re-render for every word.
  const caption = useRef<HTMLParagraphElement>(null);
  const [speaking, setSpeaking] = useState<"intro" | "introHelp" | null>(null);
  const request = useRef(0);
  const spokenLanguage = useRef(language);
  const stopVoice = useCallback(() => {
    request.current++;
    voice.stop();
    setSpeaking(null);
    setUnavailable(false);
  }, [voice.stop]);
  // Settings and updates from another tab bypass the welcome language buttons.
  // Invalidate late audio callbacks before the translated captions are painted.
  useLayoutEffect(() => {
    if (spokenLanguage.current === language) return;
    spokenLanguage.current = language;
    stopVoice();
    setAsked(false);
  }, [language, stopVoice]);
  const showWord = (index: number | null) => {
    const box = caption.current;
    if (!box) return;
    box.querySelector(".word-narrated")?.classList.remove("word-narrated");
    box.querySelectorAll<HTMLElement>("[data-k]").forEach(span =>
      span.classList.toggle("word-said", index !== null && Number(span.dataset.k) < index));
    if (index === null) return;
    const word = box.querySelector(`[data-k="${index}"]`);
    word?.classList.add("word-narrated");
    // Only the phrase being spoken is on screen, so the bubble stays short on a phone.
    const phrase = word?.parentElement;
    if (phrase && !phrase.hasAttribute("data-on")) {
      box.querySelector("[data-on]")?.removeAttribute("data-on");
      phrase.setAttribute("data-on", "");
    }
  };
  const phrases = useMemo(() => speaking ? bubblePhrases(lines[language][speaking]) : [], [language, speaking]);
  async function say(line: "intro" | "introHelp") {
    const id = ++request.current;
    voice.activate();
    setUnavailable(false);
    setSpeaking(line);
    const outcome = await voice.speak([{ language, line, follow: index => {
      if (id === request.current) showWord(index);
    } }], { introduction: true });
    if (id !== request.current) return;
    showWord(null);
    setSpeaking(current => current === line ? null : current);
    setUnavailable(outcome === "unavailable");
  }
  // «Попробовать бесплатно»: down to Shyraq's intro (or the sign-in step), focus on its first button.
  function startHere() {
    const target = document.getElementById("start");
    if (!target) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    target.querySelector<HTMLElement>(".shyraq-listen-hero, .guide-welcome-buttons button")?.focus({ preventScroll: true });
  }
  async function listen() {
    if (voice.playing) { stopVoice(); return; }
    await say("intro");
  }

  return (
    <div className="world-shell welcome-shell guide-welcome">
      <header className="world-bar">
        <BookserWordmark />
        <div className="bar-actions"><GuideSettingsButton /><ThemeToggle /></div>
      </header>
      {!isNativeApp && <LandingHero language={language} onStart={startHere} onPreview={stopVoice} appleMark={<AppleMark />} />}
      <main id="start" className="guide-landing" data-step={intro ? "intro" : "sign-in"} aria-labelledby="welcome-title" lang={language}>
        {intro && <div className="guide-landing-languages language-choices" role="group" aria-label={GUIDE_SETTINGS_COPY[language].language}>
          {LANGUAGES.map(option => <button key={option.value} type="button" lang={option.value}
            aria-pressed={language === option.value} onClick={() => {
              if (language === option.value) { stopVoice(); setAsked(false); }
              else setLanguage(option.value);
            }}>
            {option.label}
          </button>)}
        </div>}
        {/* Bookser and his name tag: one block, so the caption always sits right under him. */}
        <figure className="guide-landing-art">
          <div className="guide-landing-stage" aria-hidden="true">
            <Sparks />
            <ShyraqAvatar tickleSound={effects && spoken && language} subscribeVoiceLevel={voice.subscribeVoiceLevel} playing={voice.playing} mood={asked ? "encourage" : "hello"} />
          </div>
          {!isNativeApp && <figcaption className="pill-tag landing-meet">{LANDING[language].meet}</figcaption>}
        </figure>
        <section className="guide-landing-copy">
          {/* Shyraq's speech bubble: his greeting, then the words he is saying right now. */}
          <div className="guide-bubble" data-speaking={speaking ? "true" : undefined}>
            <h1 id="welcome-title" className={intro && (speaking || asked) ? "sr-only" : undefined}>{intro ? c.hello : c.parent}</h1>
            {!intro && <p>{isNativeApp ? c.appCopy : APPLE_SIGN_IN ? c.parentCopyApple : c.parentCopy}</p>}
            {intro && speaking && <p ref={caption} className="guide-karaoke" aria-live="off" lang={language}>
              {phrases.map((phrase, order) => <span key={speaking + order} className="guide-phrase" data-on={order === 0 ? "" : undefined}>
                {phrase.map(({ word, index }) => <span key={index} data-k={index}>{word} </span>)}
              </span>)}
            </p>}
            {intro && asked && !speaking && <p className="shyraq-intro-answer" role="status">{lines[language].introHelp}</p>}
          </div>
          {intro ? <>
            {/* The first thing a child sees: one big button to hear Shyraq. */}
            <button type="button" className="shyraq-listen-hero" data-primary data-playing={voice.playing} onClick={() => void listen()}>
              <span className="shyraq-listen-icon" aria-hidden="true">
                {voice.playing ? <Pause size={30} strokeWidth={2.6} /> : <Volume2 size={30} strokeWidth={2.6} />}
              </span>
              <span>{voice.playing ? c.pause : c.listen}</span>
            </button>
            <div className="guide-welcome-buttons shyraq-options">
              <button type="button" aria-pressed={asked} onClick={() => {
                setAsked(true);
                void say("introHelp");
              }}>{c.initialQuestion}</button>
              <button type="button" className="guide-next" onClick={next}>{c.next}<ArrowRight size={20} strokeWidth={2.4} aria-hidden="true" /></button>
            </div>
            {unavailable && <p className="guide-audio-note" role="status">{c.unavailable}</p>}
            <details className="guide-transcript">
              <summary>{c.transcript}</summary>
              <p>{lines[language].intro}</p>
            </details>
          </> : <>
            {/* Three tiers (design QA 2026-12-17): one gold primary, equal-width secondary buttons, quiet links.
                In the app the family library opens without an account (local data), so it is the primary;
                the sign-in buttons follow, Apple first, as large as Google (App Store 4.8, Apple HIG).
                On the web the primary is Google, and the guest path sits under «или» as a full button. */}
            <div className="guide-welcome-buttons sign-in-stack" aria-busy={busy}>
              {isNativeApp
                ? <>
                  <button className="world-primary" data-primary disabled={busy} onClick={() => void loginAsGuest()}>{c.appStart}<ArrowRight size={20} aria-hidden="true" /></button>
                  <p className="sign-in-or" aria-hidden="true"><span>{c.or}</span></p>
                  {providerOrder().map(provider => providerButton(provider))}
                </>
                : <>
                  {/* With Apple on the website both providers are equal buttons, Apple first on Apple devices. */}
                  {APPLE_SIGN_IN ? providerOrder().map((provider, i) => providerButton(provider, i === 0))
                    : <button className="world-primary" data-primary disabled={busy} onClick={() => void login("google")}>{c.google}</button>}
                  {TELEGRAM_BOT_ID > 0 && <button className="sign-in-provider sign-in-telegram" disabled={busy} onClick={() => void login("telegram")}><TelegramMark />{c.telegram}</button>}
                  <p className="sign-in-or" aria-hidden="true"><span>{c.or}</span></p>
                  <button className="sign-in-provider sign-in-guest" disabled={busy} onClick={() => void loginAsGuest()}>{c.guest}</button>
                </>}
            </div>
            <div className="sign-in-links">
              <button type="button" className="bar-link guide-replay" onClick={() => setIntro(true)}><Volume2 size={18} aria-hidden="true" />{c.replay}</button>
              {window.location.origin === bookserOrigin && <a className="bar-link" href={transferLink(location.pathname + location.search)}>{PROFILE_COPY[language].transfer}</a>}
            </div>
            {error && <p className="welcome-error" role="alert">{error}</p>}
          </>}
        </section>
      </main>
      {!isNativeApp && <LandingMore language={language} />}
      {/* Our own «Входим…» with Bookser while Google or Apple sign the parent in, never a blank or Firebase page. */}
      {auth.signingIn && <div className="sign-in-progress" role="status" aria-live="polite" lang={language}>
        <Bookser size={132} mood="hello" />
        <p className="sign-in-progress-title">{c.signingIn}</p>
        <p className="sign-in-progress-hint">{c.signingInHint}</p>
      </div>}
      <span className="sr-only" data-reading-room-edition>Bookser</span>
    </div>
  );
}
