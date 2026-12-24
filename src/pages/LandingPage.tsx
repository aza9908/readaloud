import { isFrontDoor } from "@/shyrak/state";
import ReadingStart from "./ReadingStart";
import { FREE_COPY } from "@/lib/freeReading";
import { CLASS_ENTRY } from "@/lib/classEntry";
import { useLocation } from "wouter";
import { PROFILE_COPY } from "@/lib/profileCopy";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GUIDE_SETTINGS_COPY } from "@/lib/readerCopy";
import { ArrowRight, Pause, Play, Volume2 } from "lucide-react";
import { bookserOrigin, transferLink } from "@/lib/appAddress";
import type { useAuth } from "@/hooks/useAuth";
import { prepareWebSignIn } from "@/lib/firebase";
import { isIOSApp, isNativeApp } from "@/lib/platform";
import { useGuideVoice } from "@/hooks/useGuideVoice";
import { ShyraqAvatar } from "@/components/ShyraqAvatar";
import { GuideSettingsButton, useGuidePreferences } from "@/components/GuidePreferences";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BookserWordmark } from "@/components/ReadingWorld";
import { LANGUAGES } from "@/lib/types";
import lines from "@/lib/guideLines.json";
import { bubblePhrases } from "@/lib/shyraqLines";
import { AppleAppHint, AppleMark, ProviderButtons, TelegramButton } from "@/components/ProviderButtons";
import { useAppleSignIn } from "@/hooks/useAppleSignIn";
import { LandingHero, LandingMore } from "@/components/LandingHero";
import { LANDING } from "@/lib/landingCopy";

const labels = {
  ru: {
    hello: "Привет, я Bookser!", initialQuestion: "Что мы будем делать?", listen: "Послушать Bookser", pause: "Остановить озвучку", next: "Продолжить к входу",
    transcript: "Прочитать вступление",
    parent: "Начнём с родителя", parentCopy: "Войди через Google, затем создай профиль читателя с именем и возрастом.",
    parentCopyApple: "Войди через Apple или Google, затем создай профиль читателя с именем и возрастом.",
    appCopy: "Войдите через Apple или Google. Можно читать и без аккаунта.", appStart: "Читать без входа",
    or: "или", guest: "Попробовать без входа", replay: "Послушать интро", help: "Как читать с Bookser?",
    unavailable: "Озвучка пока недоступна. Вступление можно прочитать здесь.",
    signingIn: "Входим…",
  },
  kk: {
    hello: "Сәлем, менің атым Bookser!", initialQuestion: "Не істейміз?", listen: "Bookser-ді тыңдау", pause: "Дыбысты тоқтату", next: "Кіруге өту",
    transcript: "Кіріспені оқу",
    parent: "Алдымен ата-ана кіреді", parentCopy: "Google арқылы кіріп, оқырманның аты мен жасын көрсет.",
    parentCopyApple: "Apple немесе Google арқылы кіріп, оқырманның аты мен жасын көрсет.",
    appCopy: "Apple немесе Google арқылы кіріңіз. Аккаунтсыз да оқуға болады.", appStart: "Кірмей оқу",
    or: "немесе", guest: "Кірмей байқап көру", replay: "Кіріспені тыңдау", help: "Bookser-мен қалай оқимыз?",
    unavailable: "Дыбыс әзірге қолжетімсіз. Кіріспені осы жерден оқи аласың.",
    signingIn: "Кіріп жатырмыз…",
  },
  en: {
    hello: "Meet Bookser", initialQuestion: "What will we do?", listen: "Listen to Bookser", pause: "Stop audio", next: "Continue to sign-in",
    transcript: "Read the introduction",
    parent: "Start with a parent", parentCopy: "Sign in with Google, then create a reader profile with a name and age.",
    parentCopyApple: "Sign in with Apple or Google, then create a reader profile with a name and age.",
    appCopy: "Sign in with Apple or Google, or read as a guest.", appStart: "Read as a guest",
    or: "or", guest: "Try without signing in", replay: "Listen to the intro", help: "How do I read with Bookser?",
    unavailable: "Audio is temporarily unavailable. You can read the introduction here.",
    signingIn: "Signing you in…",
  },
};

type LandingProps = { auth: ReturnType<typeof useAuth>; replay: () => void };

export default function LandingPage(props: LandingProps) {
  // Do not capture shared books, transferred accounts, sign-in redirects or the web landing page.
  if (isIOSApp && import.meta.env.VITE_IOS_STOREKIT_MONTHLY === "1" &&
      "families" in props.auth && isFrontDoor(window.location)) {
    return <ReadingStart auth={props.auth} replay={props.replay} />;
  }
  return <AccountLanding {...props} />;
}

function AccountLanding({ auth, replay }: LandingProps) {
  const { login, loginAsGuest, error } = auth;
  const [, navigate] = useLocation();
  const monthly = isIOSApp && import.meta.env.VITE_IOS_STOREKIT_MONTHLY === "1";
  // The direct account picker can start while Bookser checks the session.
  // Guest creation and redirects still wait for that check.
  const busy = auth.loading || auth.busy;
  const providerBusy = "providerBusy" in auth ? auth.providerBusy : busy;
  const apple = useAppleSignIn();
  const { language, setLanguage, effects, spoken } = useGuidePreferences();
  const voice = useGuideVoice();
  // The short, interactive reading tutorial is now opt-in under Settings.
  // The narrated movie can be replayed above the sign-in options.
  const [intro, setIntro] = useState(false);
  useEffect(() => { if (!intro) prepareWebSignIn(); }, [intro]);
  const [unavailable, setUnavailable] = useState(false);
  const [asked, setAsked] = useState(false);
  const c = labels[language];

  function next() {
    stopVoice();
    setIntro(false);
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
        <div className="bar-actions"><GuideSettingsButton practice={busy || intro ? undefined : {
          label: c.help,
          open: () => {
            setAsked(false);
            setIntro(true);
            requestAnimationFrame(startHere);
          },
        }} /><ThemeToggle /></div>
      </header>
      {!isNativeApp && <LandingHero language={language} onStart={startHere} onPreview={stopVoice} appleMark={<AppleMark />} />}
      <main id="start" className="guide-landing" data-native={isNativeApp || undefined} data-step={intro ? "intro" : "sign-in"} aria-labelledby="welcome-title" lang={language}>
        {(intro || isNativeApp) && <div className="guide-landing-languages language-choices" role="group" aria-label={GUIDE_SETTINGS_COPY[language].language}>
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
            <ShyraqAvatar tickleSound={effects && spoken && language} subscribeVoiceLevel={voice.subscribeVoiceLevel} playing={voice.playing} mood={asked ? "encourage" : "hello"} />
          </div>
          {!isNativeApp && <figcaption className="pill-tag landing-meet">{LANDING[language].meet}</figcaption>}
        </figure>
        <section className="guide-landing-copy">
          {/* Shyraq's speech bubble: his greeting, then the words he is saying right now. */}
          <div className="guide-bubble" data-speaking={speaking ? "true" : undefined}>
            <h1 id="welcome-title" className={intro && (speaking || asked) ? "sr-only" : undefined}>{intro ? c.hello : c.parent}</h1>
            {!intro && <p>{monthly ? FREE_COPY[language].welcome : isNativeApp ? c.appCopy : apple ? c.parentCopyApple : c.parentCopy}</p>}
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
            <div className="guide-welcome-buttons sign-in-stack" aria-busy={providerBusy}>
              <button type="button" className="sign-in-provider guide-replay" disabled={busy} onClick={replay}>
                <span aria-hidden="true"><Play size={16} fill="currentColor" /></span>{c.replay}
              </button>
              {isNativeApp
                ? <>
                  <ProviderButtons apple language={language} busy={providerBusy} login={login} primary />
                  <p className="sign-in-or" aria-hidden="true"><span>{c.or}</span></p>
                  <button className="world-primary" disabled={busy} onClick={() => void loginAsGuest()}>{monthly ? { ru: "Продолжить как гость", kk: "Қонақ ретінде жалғастыру", en: "Continue as a guest" }[language] : c.appStart}<ArrowRight size={20} aria-hidden="true" /></button>
                  {monthly && <button className="sign-in-provider sign-in-guest" disabled={busy}
                    onClick={() => void loginAsGuest(() => navigate("/profiles?class=1", { replace: true }))}>{CLASS_ENTRY[language].student}</button>}
                </>
                : <>
                  {/* With Apple on the website both providers are equal buttons, Apple first on Apple devices. */}
                  {apple ? <ProviderButtons apple={apple} language={language} busy={providerBusy} login={login} primary />
                    : <button className="world-primary" data-primary disabled={providerBusy} onClick={() => void login("google")}>{PROFILE_COPY[language].google}</button>}
                  <TelegramButton language={language} busy={busy} login={login} />
                  {!apple && <AppleAppHint language={language} />}
                  <p className="sign-in-or" aria-hidden="true"><span>{c.or}</span></p>
                  <button className="sign-in-provider sign-in-guest" disabled={busy} onClick={() => void loginAsGuest()}>{c.guest}</button>
                </>}
            </div>
            {window.location.origin === bookserOrigin && <div className="sign-in-links">
              <a className="bar-link" href={transferLink(location.pathname + location.search)}>{PROFILE_COPY[language].transfer}</a>
            </div>}
            {error && <p className="welcome-error" role="alert">{error}</p>}
          </>}
        </section>
      </main>
      {!isNativeApp && <LandingMore language={language} />}
      {auth.signingIn && <span role="status" className="sr-only" lang={language}>{c.signingIn}</span>}
      <span className="sr-only" data-reading-room-edition>Bookser</span>
    </div>
  );
}
