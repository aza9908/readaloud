import { useFamilyReaders } from "@/components/FamilyReaders";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { History, Languages, Medal } from "lucide-react";
import { BookserIcon, LanguageMark } from "@/components/BookserIcon";
import { ReadingMetrics, AchievementBadge } from "@/components/ReadingMetrics";
import { SectionHeader } from "@/components/RoomControls";
import { useAuth } from "@/hooks/useAuth";
import { getAchievements, watchReadingSessions, setKazakhSpeechOptIn, setPronunciationOptIn } from "@/lib/firestore";
import { badgeById } from "@/lib/achievements";
import {
  LANGUAGES,
  type Achievement,
  type ChildProfile,
  type Language,
  type ReadingSession,
} from "@/lib/types";
import { RewardsPanel } from "@/components/RewardsPanel";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { FamilyReadingReport, SessionDetail } from "@/components/FamilyReadingReport";
import { WeeklyReport } from "@/components/WeeklyReport";
import { ParentRewardsManager } from "@/components/ParentRewardsManager";
import { ParentGate } from "@/components/ParentGate";
import { isUnlockFresh, UNLOCK_TTL_MS } from "@/lib/parentGate";

import { KAZAKH_SPEECH_ENABLED } from "@/lib/kazakhSpeech";

function SpeechPreference({ uid, profile, sounds = false }: { uid: string; profile: ChildProfile; sounds?: boolean }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [pendingValue, setPendingValue] = useState<boolean | null>(null);
  const savedValue = sounds ? profile.pronunciationOptIn === true : profile.kazakhSpeechOptIn === true;
  const descriptionId = sounds ? "phonetic-detail" : "kk-speech-detail";
  useEffect(() => {
    if (pendingValue === savedValue) setPendingValue(null);
  }, [pendingValue, savedValue]);
  const save = async (checked: boolean) => {
    setSaving(true);
    setError(false);
    setPendingValue(checked);
    try { await (sounds ? setPronunciationOptIn : setKazakhSpeechOptIn)(uid, profile.id, checked); }
    catch { setPendingValue(null); setError(true); }
    finally { setSaving(false); }
  };
  return (
    <section className="card space-y-2 p-5">
      <label className="flex items-center justify-between gap-4">
        <span className="font-display font-bold">{sounds ? "Чтение по записи и проверка произношения" : "Чтение по фразам на казахском"}</span>
        <input type="checkbox" className="h-5 w-5 shrink-0 accent-brand-500" aria-describedby={descriptionId}
          checked={pendingValue ?? savedValue} disabled={saving} onChange={event => void save(event.target.checked)} />
      </label>
      <p id={descriptionId} className="text-sm text-ink-soft">
        {sounds ? "Для русского, казахского и английского. Сервер Bookser в Бельгии распознаёт до 8 секунд чтения или сравнивает звуки одного слова в записи до 4 секунд. В отчёт попадут число попыток и слова для повторения."
          : profile.name+" сможет записать до 8 секунд чтения за раз. Сервер Bookser в Бельгии распознаёт фразу."}
        Запись и расшифровка не сохраняются. Эту настройку можно выключить в любой момент.
      </p>
      {error && <p role="alert">Не удалось сохранить настройку. Попробуйте ещё раз.</p>}
    </section>
  );
}

function fmtDuration(ms: number): string {
  if (ms < 1000) return "—";
  const totalSec = Math.round(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min === 0) return `${sec} сек`;
  return `${min} мин ${sec} сек`;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const { profiles: family } = useFamilyReaders();
  const profiles = family ?? [];
  const [choice, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get("profile"));
  const selected = profiles.find(p => p.id === choice)?.id ?? profiles[0]?.id;
  const [history, setHistory] = useState<{owner: string; rows: ReadingSession[]; error?: boolean} | null>(null);
  const [badges, setBadges] = useState<{owner: string; rows: Achievement[]} | null>(null);
  const [retry, setRetry] = useState(0);
  const owner = user?.uid + "/" + selected;
  const sessions = history?.owner === owner ? history.rows : [];
  const achievements = badges?.owner === owner ? badges.rows : [];
  const [langFilter, setLangFilter] = useState<Language | "all">("all");
  /**
   * Когда родитель ввёл код. Разрешение живёт ограниченное время, иначе
   * ребёнок откроет дашборд следом за родителем на том же телефоне.
   * Держим в памяти, а не в localStorage: закрыл вкладку — код нужен снова.
   */
  const [unlockedAt, setUnlockedAt] = useState<number | null>(null);
  useEffect(() => {
    if (unlockedAt === null) return;
    const timer=window.setTimeout(() => setUnlockedAt(null), Math.max(0, unlockedAt + UNLOCK_TTL_MS - Date.now()));
    return () => window.clearTimeout(timer);
  },[unlockedAt]);
  const unlocked = isUnlockFresh(unlockedAt, Date.now());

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

  // Дашборд закрыт кодом: здесь управление наградами и списание монет,
  // и без замка ребёнок мог бы сам себе всё выдать.
  if (!unlocked) {
    return (
      <ParentGate
        uid={user.uid}
        onUnlocked={() => setUnlockedAt(Date.now())}
        onCancel={() => navigate("/profiles")}
      />
    );
  }

  return (
    <main className="section-shell report-shell">
      <SectionHeader title="Родительский дашборд" onBack={() => navigate("/profiles")} />

      {profiles.length > 1 && (
        <div className="reader-tabs" role="group" aria-label="Читатели">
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
        <div className="report-content">
          <section className="report-overview">
            <div className="report-owner">
              <ProfileAvatar profileId={profile.id} value={profile.avatar} size={60} />
              <div>
                <p className="text-2xl font-display font-extrabold text-ink dark:text-white leading-tight">
                  {profile.name}
                </p>
                <p className="text-sm text-ink-faint">
                  {profile.age} лет · {LANGUAGES.find((l) => l.value === profile.defaultLanguage)?.label}
                </p>
              </div>
            </div>

            <ReadingMetrics books={profile.booksCompleted} time={fmtDuration(profile.totalMs)} pace={avgWpm} coins={profile.coins ?? 0} />
          </section>

          {history?.owner !== owner ? <p role="status">Загружаем отчёт о чтении…</p>
            : history.error ? <p role="alert">Не удалось загрузить занятия. <button className="bar-link" onClick={() => setRetry(n=>n+1)}>Повторить</button></p>
            : <><WeeklyReport profile={profile} sessions={sessions} /><FamilyReadingReport sessions={sessions} /></>}
          {KAZAKH_SPEECH_ENABLED && <><SpeechPreference key={profile.id+"-kk"} uid={user.uid} profile={profile} /><SpeechPreference key={profile.id+"-sounds"} uid={user.uid} profile={profile} sounds /></>}

          <ParentRewardsManager uid={user.uid} />

          <RewardsPanel language={profile.defaultLanguage} coins={profile.coins ?? 0} />

          {history?.owner === owner && !history.error && <div className="card p-4">
            <p className="font-display font-bold text-ink dark:text-white mb-3"><Languages className="section-symbol" /> По языкам</p>
            <div className="grid grid-cols-3 gap-2 text-center">
              {LANGUAGES.map((l) => (
                <div key={l.value} className="rounded-2xl bg-black/[0.03] dark:bg-white/5 p-3">
                  <p className="language-caption"><LanguageMark language={l.value} />{l.label}</p>
                  <p className="text-lg font-display font-extrabold text-ink dark:text-white">
                    {profile.byLanguage?.[l.value]?.books ?? 0} <span className="text-xs font-normal">дочитано</span>
                  </p>
                  <p className="text-xs text-ink-faint">{fmtDuration(sessions.filter(s => s.language === l.value).reduce((ms, s) => ms + (s.durationMs || 0), 0))}</p>
                </div>
              ))}
            </div>
          </div>}

          <div>
            <p className="font-display font-bold text-ink dark:text-white mb-2"><Medal className="section-symbol" /> Достижения</p>
            {achievements.length === 0 ? (
              <div className="card p-4 text-center text-ink-faint text-sm">
                Пока нет достижений. Начни читать!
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

          <div>
            <div className="history-heading">
              <p className="font-display font-bold text-ink dark:text-white"><History className="section-symbol" /> История чтения</p>
              <div className="flex gap-1 shrink-0">
                <button
                  aria-pressed={langFilter === "all"} onClick={() => setLangFilter("all")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                    langFilter === "all"
                      ? "bg-brand-500 text-white"
                      : "bg-white dark:bg-[var(--surface)] text-ink-faint shadow-sm"
                  }`}
                >
                  Все
                </button>
                {LANGUAGES.map((l) => (
                  <button
                    key={l.value}
                    aria-label={l.label} aria-pressed={langFilter === l.value} onClick={() => setLangFilter(l.value)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                      langFilter === l.value
                        ? "bg-brand-500 text-white"
                        : "bg-white dark:bg-[var(--surface)] text-ink-faint shadow-sm"
                    }`}
                  >
                    <LanguageMark language={l.value} />
                  </button>
                ))}
              </div>
            </div>
            {shownSessions.length === 0 ? (
              <div className="card p-6 text-center text-ink-faint text-sm"><BookserIcon value="book" size={30} /> Пока нет занятий чтением</div>
            ) : (
              <div className="space-y-2">
                {shownSessions.map((s) => (
                  <div key={s.id} className="card p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-ink dark:text-white truncate">
                        <LanguageMark language={s.language} announce /> {s.bookTitle}
                      </p>
                      <p className="text-xs text-ink-faint">
                        {new Date(s.updatedAt).toLocaleDateString("ru-RU")} · {s.wordsRead} слов · {fmtDuration(s.durationMs)} · {s.wpm} сл/мин
                      </p>
                      <SessionDetail session={s} />
                    </div>
                    <span role="img" aria-label={s.completed ? "Прочитано" : "В процессе"}><BookserIcon value={s.completed ? "star" : "⏳"} size={27} /></span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
