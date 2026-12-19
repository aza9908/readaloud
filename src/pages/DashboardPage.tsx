import { durationText, LIBRARY_COPY, unitCount } from "@/lib/childCopy";
import { ageText } from "@/lib/profileCopy";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { PARENT_COPY } from "@/lib/parentDashboardCopy";
import { useFamilyReaders } from "@/components/FamilyReaders";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ChevronDown, CreditCard, History, Languages, Medal, Users } from "lucide-react";
import { BookserIcon, LanguageMark } from "@/components/BookserIcon";
import { ReadingMetrics, AchievementBadge } from "@/components/ReadingMetrics";
import { SectionHeader } from "@/components/RoomControls";
import { useAuth } from "@/hooks/useAuth";
import { ProviderButtons } from "@/components/ProviderButtons";
import { isIOSApp } from "@/lib/platform";
import { passEntry } from "@/shyrak/state";
import { getAchievements, watchReadingSessions } from "@/lib/firestore";
import { badgeById } from "@/lib/achievements";
import {
  LANGUAGES,
  type Achievement,
  type Language,
  type ReadingSession,
} from "@/lib/types";
import { RewardsPanel } from "@/components/RewardsPanel";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { FamilyReadingReport, SessionDetail } from "@/components/FamilyReadingReport";
import { WeeklyReport } from "@/components/WeeklyReport";
import { PhoneticReport } from "@/components/PhoneticReport";
import { ParentRewardsManager } from "@/components/ParentRewardsManager";
import { TiynExplainer } from "@/components/TiynExplainer";
import { ParentGate } from "@/components/ParentGate";
import { SubscriptionCard } from "@/components/SubscriptionCard";
import { DeleteAccountCard } from "@/components/DeleteAccountCard";
import { useParentAccess } from "@/components/ParentAccess";
import { PRIVACY_URL, SUPPORT_URL, TERMS_URL } from "@/lib/legal";
import { CREDITS_PATH } from "@/lib/bookCredits";

export default function DashboardPage() {
  const { language } = useGuidePreferences();
  const c = PARENT_COPY[language];
  const languages = LIBRARY_COPY[language].languages;
  const fmtDuration = (ms: number) => ms < 1000 ? "—" : durationText(language, ms);
  const auth = useAuth();
  const { user } = auth;
  const [, navigate] = useLocation();
  const { profiles: family } = useFamilyReaders();
  const profiles = family ?? [];
  const [choice, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get("profile"));
  const selected = profiles.find(p => p.id === choice)?.id ?? profiles[0]?.id;
  const [history, setHistory] = useState<{owner: string; rows: ReadingSession[]; error?: boolean} | null>(null);
  const [badges, setBadges] = useState<{owner: string; rows: Achievement[]} | null>(null);
  const [billingOpen, setBillingOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const owner = user?.uid + "/" + selected;
  const sessions = history?.owner === owner ? history.rows : [];
  const achievements = badges?.owner === owner ? badges.rows : [];
  const [langFilter, setLangFilter] = useState<Language | "all">("all");
  /**
   * Разрешение родителя общее на приложение (ParentAccess): 10 минут после
   * кода, снимается после минуты в фоне и при открытии профиля ребёнка.
   * Держим в памяти, а не в localStorage: закрыл вкладку, и код нужен снова.
   */
  const { unlocked, lock } = useParentAccess();

  useEffect(() => {
    if (!unlocked || !user || !selected) return;
    let active = true;
    const stop = watchReadingSessions(user.uid, selected, rows => { if(active) setHistory({owner,rows}); },
      () => { if(active) setHistory({owner,rows:[],error:true}); });
    void getAchievements(user.uid,selected).then(rows => { if(active) setBadges({owner,rows}); }).catch(() => { if(active) setBadges(null); });
    return () => { active=false; stop(); };
  }, [user, selected, owner, unlocked, retry]);

  const profile = profiles.find((p) => p.id === selected);
  const avgWpm =
    profile && profile.totalMs > 3000
      ? Math.round(profile.totalWords / (profile.totalMs / 60000))
      : 0;
  const shownSessions = sessions.filter(
    (s) => langFilter === "all" || s.language === langFilter,
  );

  if (!user) return null;

  // Дашборд закрыт кодом целиком: отчёты, одобрение наград, менеджер наград,
  // подписка и удаление аккаунта. Без замка ребёнок выдал бы себе всё сам.
  // Семья без кода (гости, старые аккаунты) придумывает его здесь.
  if (!unlocked) {
    return <ParentGate purpose="dashboard" onCancel={() => navigate("/profiles")} />;
  }

  return (
    <main className="section-shell report-shell">
      <SectionHeader title={c.dashboard} onBack={() => navigate("/profiles")} />

      <div className="parent-sections" role="group" aria-label={c.dashboard}>
        <button type="button" aria-pressed={!billingOpen} onClick={() => setBillingOpen(false)}>
          <Users size={20} aria-hidden="true" />{c.family}
        </button>
        <button type="button" aria-pressed={billingOpen} onClick={() => setBillingOpen(true)}>
          <CreditCard size={20} aria-hidden="true" />{c.billing}
        </button>
      </div>
      {billingOpen && <SubscriptionCard uid={user.uid} />}

      {isIOSApp && !billingOpen && "families" in auth && (
        <section className="ios-family-login" aria-labelledby="family-account-title">
          <h2 id="family-account-title">{user.isAnonymous
            ? { ru: "Войти в семейный аккаунт", kk: "Отбасылық аккаунтқа кіру", en: "Sign in to your family account" }[language]
            : { ru: "Сменить аккаунт", kk: "Аккаунтты ауыстыру", en: "Switch accounts" }[language]}</h2>
          <div className="sign-in-stack guest-sign-in" aria-busy={auth.busy}>
            <ProviderButtons apple language={language} busy={auth.busy}
              login={provider => auth.login(provider, () => {
                lock();
                passEntry();
                navigate("/profiles", { replace: true });
              })} />
          </div>
          {auth.error && <p role="alert">{auth.error}</p>}
        </section>
      )}

      {!billingOpen && profiles.length > 1 && (
        <div className="reader-tabs" role="group" aria-label={c.readers}>
          {profiles.map((p) => (
            <button
              key={p.id}
              aria-pressed={selected === p.id} onClick={() => setSelected(p.id)}
              className={`px-4 py-2 rounded-full font-bold text-sm transition-colors ${
                selected === p.id
                  ? "bg-brand-500 text-white"
                  : "bg-white dark:bg-[var(--surface)] text-ink-soft dark:text-ink-faint shadow-sm"
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}

      {profile && (
        <div className="report-content" hidden={billingOpen}>
          <section className="report-overview">
            <div className="report-owner">
              <ProfileAvatar language={language} profileId={profile.id} value={profile.avatar} size={60} />
              <div>
                <p className="text-2xl font-display font-extrabold text-ink dark:text-white leading-tight">
                  {profile.name}
                </p>
                <p className="text-sm text-ink-faint">
                  {ageText(profile.age, language)} · {languages[profile.defaultLanguage]}
                </p>
              </div>
            </div>

            <ReadingMetrics books={profile.booksCompleted} time={fmtDuration(profile.totalMs)} pace={avgWpm} coins={profile.coins ?? 0} />
          </section>

          {history?.owner !== owner ? <p role="status">{c.loading}</p>
            : history.error ? <p role="alert">{c.failed} <button className="bar-link" onClick={() => setRetry(n=>n+1)}>{c.retry}</button></p>
            : <><WeeklyReport profile={profile} sessions={sessions} /><FamilyReadingReport key={profile.id} sessions={sessions} practice={profile.lastPractice} />
              <PhoneticReport key={owner} profile={profile} sessions={sessions} /></>}
          <TiynExplainer />
          <ParentRewardsManager uid={user.uid} />

          <RewardsPanel language={language} coins={profile.coins ?? 0} />

          {history?.owner === owner && !history.error && <div className="card p-4">
            <p className="font-display font-bold text-ink dark:text-white mb-3"><Languages className="section-symbol" /> {c.byLanguage}</p>
            <div className="grid grid-cols-3 gap-2 text-center">
              {LANGUAGES.map((l) => (
                <div key={l.value} className="rounded-2xl bg-black/[0.03] dark:bg-white/5 p-3">
                  <p className="language-caption"><LanguageMark language={l.value} />{languages[l.value]}</p>
                  <p className="text-lg font-display font-extrabold text-ink dark:text-white">
                    {profile.byLanguage?.[l.value]?.books ?? 0} <span className="text-xs font-normal">{c.completed}</span>
                  </p>
                  <p className="text-xs text-ink-faint">{fmtDuration(sessions.filter(s => s.language === l.value).reduce((ms, s) => ms + (s.durationMs || 0), 0))}</p>
                </div>
              ))}
            </div>
          </div>}

          <div>
            <p className="font-display font-bold text-ink dark:text-white mb-2"><Medal className="section-symbol" /> {c.badges}</p>
            {achievements.length === 0 ? (
              <div className="card p-4 text-center text-ink-faint text-sm">
                {c.empty}
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2">
                {achievements
                  .sort((a, b) => b.earnedAt - a.earnedAt)
                  .map((a) => {
                    const def = badgeById(a.id);
                    if (!def) return null;
                    return <AchievementBadge key={a.id} badge={def} />;
                  })}
              </div>
            )}
          </div>

          <details className="card report-history">
            <summary>
              <History size={19} aria-hidden="true" />
              <span>{c.history}</span>
              <ChevronDown className="history-chevron" size={18} aria-hidden="true" />
            </summary>
            <div className="report-history-body">
              <div className="history-heading" role="group" aria-label={c.filter}>
                {[{value:"all",label:c.all} as const, ...LANGUAGES].map(({value,label}) => (
                  <button
                    key={value}
                    aria-label={value === "all" ? label : languages[value]}
                    aria-pressed={langFilter === value}
                    onClick={() => setLangFilter(value)}
                  >
                    {value === "all" ? label : <LanguageMark language={value} />}
                  </button>
                ))}
              </div>
              {shownSessions.length === 0 ? (
                <div className="card p-6 text-center text-ink-faint text-sm"><BookserIcon value="book" size={30} /> {c.noSessions}</div>
              ) : (
                <div className="space-y-2">
                  {shownSessions.map((s) => (
                    <div key={s.id} className="card report-session">
                      <div className="min-w-0">
                        <p className="report-book-title">
                          <LanguageMark language={s.language} /><span className="sr-only">{languages[s.language]}</span> {s.bookTitle}
                        </p>
                        <p className="report-session-meta">
                          {new Date(s.updatedAt).toLocaleDateString(language)} · {unitCount(language, "words", s.wordsRead)} · {fmtDuration(s.durationMs)} · {s.wpm} {c.pace}
                        </p>
                        <SessionDetail session={s} />
                      </div>
                      <span role="img" aria-label={s.completed ? c.finished : c.reading}><BookserIcon value={s.completed ? "star" : "⏳"} size={27} /></span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </details>
        </div>
      )}

      {!billingOpen && <DeleteAccountCard user={user} />}
      {/* Ссылки видны и на сайте, и в приложении; кабинет уже за родительским кодом,
          так что внешние страницы открывает взрослый (правила App Store для детских приложений). */}
      <nav className="mt-6 flex flex-wrap justify-center gap-x-4 text-sm text-ink-faint legal-links" aria-label={c.legal}>
        <a className="underline" href={PRIVACY_URL} target="_blank" rel="noreferrer">{c.privacy}</a>
        <a className="underline" href={TERMS_URL} target="_blank" rel="noreferrer">{c.terms}</a>
        <a className="underline" href={SUPPORT_URL} target="_blank" rel="noreferrer">{c.support}</a>
        <button type="button" className="underline credits-link" onClick={() => navigate(CREDITS_PATH)}>{c.credits}</button>
      </nav>
    </main>
  );
}
