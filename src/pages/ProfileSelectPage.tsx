import { useFamilyReaders } from "@/components/FamilyReaders";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, BookOpen, ChevronRight, Coins, LockKeyhole, LogOut, Plus, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { chooseLocalFamily } from "@/hooks/useLocalAuth";
import { bookserOrigin, oldBookserHost, transferLink } from "@/lib/appAddress";
import { app, familySlots, selectFamily } from "@/lib/firebase";
import { LOCAL_DATA } from "@/lib/localData";
import { isNativeApp } from "@/lib/platform";
import { createProfile } from "@/lib/firestore";
import { LANGUAGES, type Language } from "@/lib/types";
import { BAND_HINT, BAND_LABEL, bandForAge, READER_AGES } from "@/lib/readingLevel";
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
  ru: { label: "Я родитель", hint: "Отчёты, награды и подписка. Откроется по родительскому коду." },
  kk: { label: "Мен ата-анамын", hint: "Есептер, марапаттар және жазылым. Ата-ана кодымен ашылады." },
  en: { label: "I’m a parent", hint: "Reports, rewards and subscription. Opens with the parent code." },
};

const years = new Intl.NumberFormat("ru", { style: "unit", unit: "year", unitDisplay: "long" });

/** What the chosen age means for the reader: the book band, and syllables for the youngest. */
function ageBandNote(age: number): string {
  const band = bandForAge(age);
  const syllables = band === "6-7" ? " Длинные слова показаны по слогам." : "";
  return `Книги для ${BAND_LABEL[band].ru}: ${BAND_HINT[band].ru}.${syllables}`;
}
const bookForms = new Intl.PluralRules("ru");
function bookCount(count: number) {
  const form = bookForms.select(count);
  return `${count} ${form === "one" ? "книга" : form === "few" ? "книги" : "книг"}`;
}

export default function ProfileSelectPage() {
  const authView = useAuth();
  const { user, logout, login, busy } = authView;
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
  const [language, setLanguage] = useState<Language>(guide.language);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // First run and idle lines: Shyraq's voice on this screen, started inside the reader's tap.
  const voice = useGuideVoice();
  const idle = useSpokenLine(voice);
  const [firstRun, setFirstRun] = useState<FirstRunReader | null>(null);
  const playingRef = useRef(false);
  playingRef.current = voice.playing;
  useIdleNudge(!!profiles && !creating && !firstRun, () => playingRef.current,
    () => void idle.say(idleLine({ screen: "profiles", readers: profiles?.length ?? 0 }, guide.language), guide.language, guide.spoken, true));
  function openReader(reader: FirstRunReader & { totalWords?: number; booksCompleted?: number }) {
    // Opening a child's shelf ends any parent unlock, whether the intro or the library comes next.
    parent.lock();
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

  if (!user) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!user || !profiles || !name.trim() || saving) return;
    setSaving(true);
    setError("");
    // Inside the tap, so Shyraq may speak when the first run starts.
    if (onboardingEnabled(localStorage)) voice.activate();
    try {
      const id = await createProfile(user.uid, { name: name.trim(), age, avatar, defaultLanguage: language });
      setCreating(false);
      setName("");
      if (onboardingEnabled(localStorage)) openReader({ id, name: name.trim(), age, defaultLanguage: language });
    } catch {
      setError("Не удалось сохранить профиль. Попробуй ещё раз.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="world-shell profile-shell">
      <header className="world-bar">
        <BookserWordmark />
        <div className="bar-actions">
          {/* В приложении вход гостевой: выйти — значит потерять библиотеку. */}
          {!isNativeApp && <button className="bar-link" onClick={() => void logout()}><LogOut size={16} aria-hidden="true" />Выйти</button>}
          <GuideSettingsButton />
          <ThemeToggle />
        </div>
      </header>

      <main>
        {(window.location.origin === bookserOrigin || (user.isAnonymous && window.location.hostname === oldBookserHost)) && (
          <div className="flex flex-wrap gap-2 mb-3">
            <a className="bar-link underline" href={transferLink("/profiles")}>Перенести гостевую библиотеку</a>
            {LOCAL_DATA && user.isAnonymous && <button className="bar-link" disabled={busy} onClick={() => void login()}>Войти через Google</button>}
            {LOCAL_DATA ? localFamilies.filter(family => family.uid !== user.uid).map((family, i) => (
              <button className="bar-link" key={family.uid} onClick={() => void chooseLocalFamily(family.uid).catch(() => setError("Не удалось открыть библиотеку."))}>
                {family.isAnonymous ? "Гостевая семья " + (i + 1) : "Семья Google"}
              </button>
            )) : familySlots().filter(slot => slot !== app.name).map((slot, i) => (
              <button className="bar-link" key={slot} onClick={() => { selectFamily(slot); window.location.assign("/profiles"); }}>
                {slot === "[DEFAULT]" ? "Семья на этом устройстве" : "Перенесённая семья " + (i + 1)}
              </button>
            ))}
          </div>
        )}
        {authView.error && <p role="alert" className="text-sm">{authView.error}</p>}
        <ShyraqSays id="profiles-title" title="Кто читает сегодня?" voice={voice}>
          {profiles?.length === 0 && <p>Добавь свой первый профиль, чтобы открыть книжную полку.</p>}
          {idle.line && <SpokenCaption ref={idle.caption} line={idle.line} className="shyraq-idle" />}
        </ShyraqSays>
        {firstRun && <FirstRunIntro uid={user.uid} reader={firstRun} voice={voice} voiced={guide.spoken}
          onDone={path => { setFirstRun(null); navigate(path); }} />}

        <section className="reader-collection" aria-labelledby="readers-title">
          <h2 id="readers-title" className="sr-only">Читатели</h2>
          <div className="profile-grid">
            {profiles === null && <div className="profile-loading" role="status">
              <span className="sr-only">Загружаем читателей…</span>
              <span className="skeleton skeleton-ticket" aria-hidden="true" /><span className="skeleton skeleton-ticket" aria-hidden="true" />
            </div>}
            {profiles?.map(p => (
              <button key={p.id} className="reader-ticket" onClick={() => openReader(p)}>
                <span className="reader-portrait" aria-hidden="true"><ProfileAvatar profileId={p.id} value={p.avatar} size={72} /></span>
                <span className="ticket-info">
                  <strong>{p.name}</strong>
                  <span className="ticket-meta"><span>{years.format(p.age)}</span><span><BookOpen size={16} aria-hidden="true" />{bookCount(p.booksCompleted ?? 0)}</span>
                    {(p.coins ?? 0) > 0 && <span className="ticket-coins" aria-label={`Монет: ${p.coins}`}><Coins size={16} aria-hidden="true" />{p.coins}</span>}
                  </span>
                </span>
                <span className="ticket-go" aria-hidden="true"><ArrowRight size={22} strokeWidth={2.6} /></span>
              </button>
            ))}
            <Dialog.Root open={creating} onOpenChange={open => { setCreating(open); if (open) { setError(""); setChoice(null); } }}>
              <Dialog.Trigger asChild>
                <button className="reader-ticket ticket-add" disabled={!profiles}><span className="add-portrait"><Plus aria-hidden="true" /></span>Новый профиль</button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="room-scrim" />
                <Dialog.Content className="room-sheet" aria-describedby={undefined}>
                  <div className="sheet-heading">
                    <Dialog.Title>Новый профиль</Dialog.Title>
                    <Dialog.Close className="round-control" aria-label="Закрыть"><X size={18} /></Dialog.Close>
                  </div>
                  <form onSubmit={submit} className="profile-form">
                    <label htmlFor="reader-name">Имя ребёнка</label>
                    <input id="reader-name" className="input" placeholder="Имя" value={name} maxLength={40} required onChange={e => setName(e.target.value)} />
                    <fieldset><legend>Аватар</legend>
                      <CompanionPicker value={avatar} onSelect={setChoice} taken={taken} />
                    </fieldset>
                    {/* Ages 6–14 (owner, 2026-12-11); the shelf, the first book and the coin rate follow the band. */}
                    <fieldset className="age-choice"><legend>Возраст</legend>
                      <div className="age-choices" role="group" aria-label="Возраст ребёнка">{READER_AGES.map(value => (
                        <button key={value} type="button" aria-pressed={age === value} aria-label={years.format(value)}
                          onClick={() => setAge(value)}>{value}</button>
                      ))}</div>
                      <p className="age-band-note" aria-live="polite">{ageBandNote(age)}</p>
                    </fieldset>
                    <fieldset><legend>Основной язык</legend>
                      <div className="language-choices">{LANGUAGES.map(l => (
                        <button key={l.value} type="button" aria-pressed={language === l.value} onClick={() => setLanguage(l.value)}>{l.label}</button>
                      ))}</div>
                    </fieldset>
                    {error && <p role="alert" className="welcome-error">{error}</p>}
                    <button className="world-primary" disabled={!name.trim() || saving}>{saving ? "Создаём…" : "Создать профиль"}</button>
                  </form>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
          {/* Вход родителя отдельно от карточек детей и всегда через код:
              разрешение, оставшееся от прошлого раза, здесь сбрасывается. */}
          <div className="reader-parents">
            <button className="world-secondary" onClick={() => { parent.lock(); navigate("/dashboard"); }}>
              <LockKeyhole size={19} aria-hidden="true" />{parentEntry[guide.language].label}<ChevronRight size={17} aria-hidden="true" />
            </button>
            <p>{parentEntry[guide.language].hint}</p>
          </div>
        </section>
      </main>
    </div>
  );
}
