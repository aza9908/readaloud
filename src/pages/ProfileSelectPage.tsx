import { ageText, ageBandNote, PROFILE_COPY } from "@/lib/profileCopy";
import { FREE_COPY } from "@/lib/freeReading";
import { CLASS_ENTRY } from "@/lib/classEntry";
import { unitCount } from "@/lib/childCopy";
import { useFamilyReaders } from "@/components/FamilyReaders";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { shyrakShell } from "@/lib/shell";
import { entryPassed, passEntry } from "@/shyrak/state";
import { useLocation, useSearch } from "wouter";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, BookOpen, ChevronRight, Coins, LockKeyhole, LogOut, Plus, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { chooseLocalFamily } from "@/hooks/useLocalAuth";
import { bookserOrigin, oldBookserHost, transferLink } from "@/lib/appAddress";
import { app, familySlots, prepareWebSignIn, selectFamily } from "@/lib/firebase";
import { LOCAL_DATA } from "@/lib/localData";
import { useAppleSignIn } from "@/hooks/useAppleSignIn";
import { GuestSignIn } from "@/components/ProviderButtons";
import { TELEGRAM_BOT_ID } from "@/lib/parentSignIn";
import { isIOSApp, isNativeApp } from "@/lib/platform";
import { createProfile } from "@/lib/firestore";
import { LANGUAGES } from "@/lib/types";
import { READER_AGES } from "@/lib/readingLevel";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CompanionPicker } from "@/components/CompanionPicker";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { BookserWordmark } from "@/components/ReadingWorld";
import { ShyraqSays } from "@/components/ShyraqSays";
import { GuideSettingsButton, useGuidePreferences } from "@/components/GuidePreferences";
import { FirstRunIntro, type FirstRunReader } from "@/components/FirstRunIntro";
import { SpokenCaption } from "@/components/SpokenCaption";
import { useGuideVoice } from "@/hooks/useGuideVoice";
import { useIdleNudge, useSpokenLine } from "@/hooks/useSpokenLine";
import { needsFirstRun, onboardingEnabled, readFirstRun } from "@/lib/firstRun";
import { idleLine } from "@/lib/shyraqLines";
import { useParentAccess } from "@/components/ParentAccess";

const parentEntry = {
  ru: { label: "Я родитель", hint: "Отчёты, награды и оплата. Откроется по родительскому коду." },
  kk: { label: "Мен ата-анамын", hint: "Есептер, марапаттар және төлем. Ата-ана кодымен ашылады." },
  en: { label: "I’m a parent", hint: "Reports, rewards and billing. Opens with the parent code." },
};

/** The public part of the reader picker. Never read a cached name,
 * profile, balance, or family selector before checking access. */
export function ReaderWelcome() {
  const { language } = useGuidePreferences();
  const [retry, setRetry] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setRetry(true), 10000);
    return () => window.clearTimeout(timer);
  }, []);
  return <div className="world-shell profile-shell">
    <header className="world-bar">
      <BookserWordmark />
      <div className="bar-actions"><GuideSettingsButton /><ThemeToggle /></div>
    </header>
    <main>
      <ShyraqSays id="profiles-title" title={PROFILE_COPY[language].title} />
      {retry && <button className="world-secondary" onClick={() => window.location.reload()}>
        {{ ru: "Попробовать снова", kk: "Қайталап көру", en: "Try again" }[language]}
      </button>}
    </main>
  </div>;
}

// The campfire shell asks «who is coming in» first (src/shyrak/EntryScreen.tsx), once per session.
const EntryScreen = lazy(() => import("@/shyrak/EntryScreen"));

export default function ProfileSelectPage({ onFreeProfileCreated }: { onFreeProfileCreated?: (id: string) => void }) {
  const freeReading = !!onFreeProfileCreated;
  const authView = useAuth();
  const { user, logout, login, busy } = authView;
  const search = useSearch();
  const student = LOCAL_DATA && user?.isAnonymous && new URLSearchParams(search).get("class") === "1";
  const apple = useAppleSignIn(!!user?.isAnonymous);
  useEffect(() => { if (user?.isAnonymous) prepareWebSignIn(); }, [user?.isAnonymous]);
  const localFamilies = "families" in authView ? authView.families : [];
  const [, navigate] = useLocation();
  const { profiles, suggested, otherAnimals } = useFamilyReaders();
  const parent = useParentAccess();
  const [creating, setCreating] = useState(false);
  const offeredFirstProfile = useRef(false);
  const [name, setName] = useState("");
  const [age, setAge] = useState(7);
  const [choice, setChoice] = useState<string | null>(null);
  const taken = otherAnimals();
  const avatar = choice && !taken.has(choice) ? choice : suggested;
  const guide = useGuidePreferences();
  const { language, setLanguage } = guide;
  const c = PROFILE_COPY[language];
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // First run and idle lines: Shyraq's voice on this screen, started inside the reader's tap.
  const voice = useGuideVoice();
  const idle = useSpokenLine(voice);
  useEffect(() => { idle.clear(); }, [language]);
  const [firstRun, setFirstRun] = useState<FirstRunReader | null>(null);
  const playingRef = useRef(false);
  playingRef.current = voice.playing;
  useIdleNudge(!!profiles && !creating && !firstRun, () => playingRef.current,
    () => void idle.say(idleLine({ screen: "profiles", readers: profiles?.length ?? 0 }, guide.language), guide.language, guide.spoken, true));
  function openReader(reader: FirstRunReader & { totalWords?: number; booksCompleted?: number }) {
    // Opening a child's shelf ends any parent unlock, whether the intro or the library comes next.
    parent.lock();
    if (student) {
      navigate("/classroom?profile=" + encodeURIComponent(reader.id));
      return;
    }
    if (freeReading) {
      navigate("/library?profile=" + encodeURIComponent(reader.id));
      return;
    }
    if (needsFirstRun({ totalWords: reader.totalWords ?? 0, booksCompleted: reader.booksCompleted ?? 0 },
      readFirstRun(localStorage, reader.id), onboardingEnabled(localStorage))) {
      voice.activate();
      idle.clear();
      setFirstRun(reader);
      return;
    }
    navigate(`/home?profile=${reader.id}`);
  }
  useEffect(() => {
    if (profiles?.length !== 0 || offeredFirstProfile.current) return;
    offeredFirstProfile.current = true;
    setCreating(true);
  }, [profiles]);

  const [entry, setEntry] = useState(() => shyrakShell && !entryPassed());
  if (!user) return null;
  if (profiles === null) return <ReaderWelcome />;
  if (!freeReading && !student && entry && profiles.length) return <Suspense fallback={<ReaderWelcome />}>
    <EntryScreen onChild={() => setEntry(false)} onParent={() => { parent.lock(); navigate("/dashboard"); }}>
      {(isIOSApp || (!isNativeApp && TELEGRAM_BOT_ID > 0)) && user.isAnonymous && "families" in authView && (
        <>
          <GuestSignIn entry apple={isIOSApp || apple} language={language} busy={busy}
            login={provider => authView.login(provider, () => { passEntry(); setEntry(false); })} />
          {authView.error && <p role="alert">{authView.error}</p>}
        </>
      )}
    </EntryScreen>
  </Suspense>;

  const transferAvailable = window.location.origin === bookserOrigin || (user.isAnonymous && window.location.hostname === oldBookserHost);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!user || !profiles || !name.trim() || saving) return;
    setSaving(true);
    setError("");
    // Inside the tap, so Shyraq may speak when the first run starts.
    if (!freeReading && !student && onboardingEnabled(localStorage)) voice.activate();
    try {
      const id = await createProfile(user.uid, { name: name.trim(), age, avatar, defaultLanguage: language });
      onFreeProfileCreated?.(id);
      setCreating(false);
      setName("");
      if (student || freeReading || onboardingEnabled(localStorage)) openReader({ id, name: name.trim(), age, defaultLanguage: language });
    } catch {
      setError(c.saveError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="world-shell profile-shell">
      <header className="world-bar">
        <BookserWordmark />
        <div className="bar-actions">
          {/* Guest libraries must remain available on the device. */}
          {!isNativeApp && <button className="bar-link" onClick={() => void logout()}><LogOut size={16} aria-hidden="true" />{c.signOut}</button>}
          <GuideSettingsButton practice={{
            label: { ru: "Смотреть историю Bookser", kk: "Bookser хикаясын көру", en: "Watch Bookser’s story" }[language],
            open: () => { voice.stop(); navigate("/intro?lang=" + language + "&from=profiles"); },
          }} />
          <ThemeToggle />
        </div>
      </header>

      <main>
        {(transferAvailable || (isNativeApp && (user.isAnonymous || localFamilies.length > 1))) && (
          <div className="flex flex-wrap gap-2 mb-3">
            {transferAvailable && <a className="bar-link underline" href={transferLink("/profiles")}>{c.transfer}</a>}
            {LOCAL_DATA ? localFamilies.filter(family => family.uid !== user.uid).map((family, i) => (
              <button className="bar-link" key={family.uid} disabled={busy} onClick={() => void chooseLocalFamily(family.uid).catch(() => setError(c.loadError))}>
                {family.isAnonymous ? c.guest : c.account} {i + 1}
              </button>
            )) : familySlots().filter(slot => slot !== app.name).map((slot, i) => (
              <button className="bar-link" key={slot} onClick={() => { selectFamily(slot); window.location.assign("/profiles"); }}>
                {slot === "[DEFAULT]" ? c.local : c.moved + " " + (i + 1)}
              </button>
            ))}
          </div>
        )}
        {LOCAL_DATA && user.isAnonymous && !student && <GuestSignIn apple={apple} language={language} busy={busy} login={login} />}
        {student && <div className="flex items-center flex-wrap justify-center gap-2">
          <p>{CLASS_ENTRY[language].pick}</p>
          <button className="bar-link" onClick={() => navigate("/profiles")}>← Bookser</button>
        </div>}
        {authView.signingIn && <p role="status" className="sr-only">{c.signInHint}</p>}
        {authView.error && <p role="alert" className="text-sm">{authView.error}</p>}
        <ShyraqSays id="profiles-title" title={c.title} voice={voice}>
          {profiles?.length === 0 && <p>{c.intro}</p>}
          {idle.line && <SpokenCaption ref={idle.caption} line={idle.line} className="shyraq-idle" />}
        </ShyraqSays>
        {firstRun && <FirstRunIntro uid={user.uid} reader={firstRun} voice={voice} voiced={guide.spoken}
          onDone={path => { setFirstRun(null); navigate(path); }} />}

        <section className="reader-collection" aria-labelledby="readers-title">
          <h2 id="readers-title" className="sr-only">{c.readers}</h2>
          <div className="profile-grid">
            {profiles?.map(p => (
              <button key={p.id} className="reader-ticket" onClick={() => openReader(p)}>
                <span className="reader-portrait" aria-hidden="true"><ProfileAvatar language={language} profileId={p.id} value={p.avatar} size={72} /></span>
                <span className="ticket-info">
                  <strong>{p.name}</strong>
                  <span className="ticket-meta"><span>{ageText(p.age, language)}</span><span><BookOpen size={16} aria-hidden="true" />{unitCount(language, "books", p.booksCompleted ?? 0)}</span>
                    {(p.coins ?? 0) > 0 && <span className="ticket-coins" aria-label={`${c.coins}: ${p.coins}`}><Coins size={16} aria-hidden="true" />{p.coins}</span>}
                  </span>
                </span>
                <span className="ticket-go" aria-hidden="true"><ArrowRight size={22} strokeWidth={2.6} /></span>
              </button>
            ))}
            <Dialog.Root open={creating} onOpenChange={open => { setCreating(open); if (open) { setError(""); setChoice(null); } }}>
              <Dialog.Trigger asChild>
                <button className="reader-ticket ticket-add" disabled={!profiles}><span className="add-portrait"><Plus aria-hidden="true" /></span>{c.add}</button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="room-scrim" />
                <Dialog.Content className="room-sheet" aria-describedby={undefined}>
                  <div className="sheet-heading">
                    <Dialog.Title>{c.add}</Dialog.Title>
                    <Dialog.Close className="round-control" aria-label={c.close}><X size={18} /></Dialog.Close>
                  </div>
                  <form onSubmit={submit} className="profile-form">
                    <label htmlFor="reader-name">{c.name}</label>
                    <input id="reader-name" className="input" placeholder={c.placeholder} value={name} maxLength={40} required onChange={e => setName(e.target.value)} />
                    <fieldset><legend>{c.avatar}</legend>
                      <CompanionPicker language={language} value={avatar} onSelect={setChoice} taken={taken} />
                    </fieldset>
                    {/* Ages 6–14 (owner, 2026-12-11); the shelf, the first book and the coin rate follow the band. */}
                    <fieldset className="age-choice"><legend>{c.age}</legend>
                      <div className="age-choices" role="group" aria-label={c.childAge}>{READER_AGES.map(value => (
                        <button key={value} type="button" aria-pressed={age === value} aria-label={ageText(value, language)}
                          onClick={() => setAge(value)}>{value}</button>
                      ))}</div>
                      <p className="age-band-note" aria-live="polite">{ageBandNote(age, language)}</p>
                    </fieldset>
                    <fieldset><legend>{c.language}</legend>
                      <div className="language-choices">{LANGUAGES.map(l => (
                        <button key={l.value} lang={l.value} type="button" aria-pressed={language === l.value} onClick={() => setLanguage(l.value)}>{l.label}</button>
                      ))}</div>
                    </fieldset>
                    {error && <p role="alert" className="welcome-error">{error}</p>}
                    <button className="world-primary" disabled={!name.trim() || saving}>{saving ? c.saving : c.save}</button>
                  </form>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
          {/* Вход родителя отдельно от карточек детей и всегда через код:
              разрешение, оставшееся от прошлого раза, здесь сбрасывается. */}
          <div className="reader-parents">
            {LOCAL_DATA && !student && <button className="world-secondary" onClick={() => {
              parent.lock(); navigate(user.isAnonymous ? "/profiles?class=1" : "/classroom");
            }}>{user.isAnonymous ? CLASS_ENTRY[language].room : CLASS_ENTRY[language].teacher}</button>}
            <button className="world-secondary" onClick={() => { parent.lock(); navigate(freeReading ? "/pro" : "/dashboard"); }}>
              <LockKeyhole size={19} aria-hidden="true" />{freeReading ? "Bookser Pro" : parentEntry[language].label}<ChevronRight size={17} aria-hidden="true" />
            </button>
            <p>{freeReading ? FREE_COPY[language].more : parentEntry[language].hint}</p>
          </div>
        </section>
      </main>
    </div>
  );
}
