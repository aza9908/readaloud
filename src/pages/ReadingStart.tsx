import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronRight, PlayCircle } from "lucide-react";
import { useLocation } from "wouter";
import { ProviderButtons } from "@/components/ProviderButtons";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import type { useLocalAuth } from "@/hooks/useLocalAuth";
import { WelcomeHeader } from "@/components/WelcomeHeader";
import { FirstStory } from "@/components/FirstStory";
import book from "@/assets/objects/book.webp";
import satchel from "@/assets/objects/satchel.webp";
import globe from "@/assets/objects/globe.webp";

const paths = ["home", "student", "teacher"] as const;
type Step = "start" | typeof paths[number] | "account";
const pictures = { home: book, student: satchel, teacher: globe };

const copy = {
  ru: {
    start: "С чего начнём?", hint: "Выбери, как хочешь читать сегодня.",
    home: ["Читать дома", "К сказкам без регистрации"],
    student: ["Я ученик", "Войти по коду от учителя"],
    teacher: ["Я учитель", "Открыть кабинет учителя"],
    account: "Уже есть аккаунт?", login: "Войти", replay: "Посмотреть вступление",
    progress: "Знакомство с Bookser",
    studentTitle: "Вместе с классом", join: "Продолжить без почты",
    studentNote: "Попроси взрослого помочь с входом. Выбери свой профиль, введи код класса и дождись одобрения учителя.",
    teacherTitle: "Кабинет учителя", teacherNote: "Войдите, чтобы управлять классом и подтверждать заявки учеников.",
    accountTitle: "С возвращением!", accountNote: "Выберите способ входа, которым пользовались раньше.",
    wait: "Проверяем вход…", busy: "Открываем…",
  },
  kk: {
    start: "Неден бастаймыз?", hint: "Бүгін қалай оқығың келеді?",
    home: ["Үйде оқу", "Аккаунтсыз ертегілерге өту"],
    student: ["Мен оқушымын", "Мұғалім берген кодпен кіру"],
    teacher: ["Мен мұғаліммін", "Мұғалім кабинетін ашу"],
    account: "Аккаунтыңыз бар ма?", login: "Кіру", replay: "Кіріспені көру",
    progress: "Bookser-мен танысу",
    studentTitle: "Сыныппен бірге", join: "Поштасыз жалғастыру",
    studentNote: "Кіру үшін ересек адамнан көмек сұра. Профиліңді таңдап, сынып кодын енгіз де, мұғалімнің рұқсатын күт.",
    teacherTitle: "Мұғалім кабинеті", teacherNote: "Сыныпты басқару және оқушылардың өтініштерін растау үшін аккаунтыңызға кіріңіз.",
    accountTitle: "Қайта қош келдіңіз!", accountNote: "Бұрын қолданған кіру тәсілін таңдаңыз.",
    wait: "Аккаунт тексерілуде…", busy: "Ашылуда…",
  },
  en: {
    start: "Where shall we start?", hint: "Choose how you’d like to read today.",
    home: ["Read at home", "See stories without signing in"],
    student: ["I’m a student", "Join with a code from my teacher"],
    teacher: ["I’m a teacher", "Open my teacher dashboard"],
    account: "Already have an account?", login: "Sign in", replay: "Watch the introduction",
    progress: "Getting started",
    studentTitle: "Read with your class", join: "Continue without email",
    studentNote: "Ask a grown-up to help you get started. Pick your profile, enter your class code and wait for your teacher to approve.",
    teacherTitle: "Teacher dashboard", teacherNote: "Sign in to manage your class and approve student requests.",
    accountTitle: "Welcome back!", accountNote: "Use the same sign-in method you used before.",
    wait: "Checking your account…", busy: "Opening…",
  },
};

type Props = {
  auth: Pick<ReturnType<typeof useLocalAuth>, "loginAsGuest" | "login" | "busy" | "loading" | "providerBusy" | "error">;
  replay: () => void;
};

export default function ReadingStart({ auth, replay }: Props) {
  const { language, setLanguage } = useGuidePreferences();
  const [, navigate] = useLocation();
  const c = copy[language];
  const [step, setStep] = useState<Step>("home");
  const main = useRef<HTMLElement>(null);
  const last = useRef<Step>(step);
  useEffect(() => {
    if (last.current === step) return;
    const previous = last.current;
    last.current = step;
    const el = main.current;
    if (!el) return;
    el.scrollTop = 0;
    const selector = step === "start" && previous !== "home" ? '[data-open="' + previous + '"]' : "h1";
    el.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  }, [step]);
  const guestBusy = auth.loading || auth.busy;
  const guest = (path: string) => void auth.loginAsGuest(() => navigate(path, { replace: true }));
  const enter = (provider: "apple" | "google") => auth.login(provider, () =>
    navigate(step === "teacher" ? "/classroom" : "/", { replace: true }));
  const root = step === "start";
  const guestLabel = auth.busy ? c.busy : auth.loading ? c.wait : undefined;

  if (step === "home") return <FirstStory language={language} setLanguage={setLanguage} replay={replay}
    onAccount={() => setStep("start")} onContinue={() => guest("/library")}
    busy={guestBusy} accountBusy={auth.busy} error={auth.error} />;

  return <main className="bs-start" ref={main} lang={language} aria-labelledby="bs-question">
    <div className="bs-wrap">
      <WelcomeHeader back={() => setStep(root ? "home" : "start")} disabled={auth.busy} />
      <div className="bs-progress" role="progressbar" aria-label={c.progress} aria-valuemin={0}
        aria-valuenow={root ? 1 : 2} aria-valuemax={2}><span /></div>
      <section className="bs-content" key={step} data-step={step}>
        {root ? <>
          <h1 id="bs-question" tabIndex={-1}>{c.start}</h1>
          <p className="bs-hint">{c.hint}</p>
          <div className="bs-paths">
            {paths.map(path => <button key={path} data-open={path} type="button" disabled={path === "home" ? guestBusy : auth.busy}
              onClick={() => path === "home" ? guest("/library") : setStep(path)}>
              <img alt="" src={pictures[path]} width="90" height="90" />
              <span><strong>{c[path][0]}</strong><span>{c[path][1]}</span></span>
              <ChevronRight size={20} aria-hidden />
            </button>)}
          </div>
          <div className="bs-existing">{c.account} <button type="button" data-open="account" className="bs-link"
            disabled={auth.busy} onClick={() => setStep("account")}>{c.login}</button></div>
          <button type="button" className="bs-movie" disabled={auth.busy} onClick={replay}>
            <PlayCircle size={18} aria-hidden />{c.replay}
          </button>
        </> : <>
          <img className="bs-object" src={step === "account" ? book : pictures[step]} alt="" width="128" height="128" />
          <h1 id="bs-question" tabIndex={-1}>{c[step === "student" ? "studentTitle" : step === "teacher" ? "teacherTitle" : "accountTitle"]}</h1>
          <p className="bs-hint">{c[step === "student" ? "studentNote" : step === "teacher" ? "teacherNote" : "accountNote"]}</p>
          {step === "student" ? <button className="bs-action" type="button" disabled={guestBusy}
            onClick={() => guest("/profiles?class=1")}>{guestLabel ?? c.join}<ArrowRight size={20} aria-hidden /></button>
            : <div className="bs-providers sign-in-stack" aria-busy={auth.providerBusy}>
              <ProviderButtons language={language} busy={auth.providerBusy} apple primary login={enter} />
            </div>}
        </>}
        {auth.error && <p role="alert" className="bs-alert">{auth.error}</p>}
      </section>
    </div>
  </main>;
}
