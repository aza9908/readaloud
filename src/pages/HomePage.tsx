import { readingLight } from "@/shyrak/progress";
/**
 * The child's home: Shyraq says hello, today's goal and the streak flame, one big card to carry on
 * with the current book, and the reading path. Everything comes from data the app already keeps.
 */
import { useMemo } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowRight, Flame, Mic } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useShelfBooks } from "@/hooks/useShelfBooks";
import { startedCopies } from "@/lib/libraryDedupe";
import { readerIllustrationBand } from "@/lib/ageIllustrations";
import { IllustrationAgeProvider } from "@/components/IllustrationAge";
import { badgeProgress, dailyGoalMinutes, dayKey, liveStreak, nextBadge, readingPath, readingWeek, readToday, type PathNode } from "@/lib/childHome";
import { BADGE_COPY, BADGE_ICON, CHILD_NAV, LIBRARY_COPY, dayCount, HOME, unitCount, WEEKDAYS } from "@/lib/childCopy";
import { missionActive, readFirstRun } from "@/lib/firstRun";
import { PICK_BLOCK_MESSAGE } from "@/lib/readingLevel";
import { ChildBar, ChildSkeleton, ChildTabBar, ReaderUnavailable, useReader } from "@/components/ChildShell";
import { ShyraqSays } from "@/components/ShyraqSays";
import { ReadingPath } from "@/components/ReadingPath";
import { BookJacket } from "@/components/BookJacket";
import { BookserIcon } from "@/components/BookserIcon";
import { RewardSheet, useRewardMoment } from "@/components/RewardSheet";
import { useGuidePreferences } from "@/components/GuidePreferences";
import { useToast } from "@/components/Toast";
import { useShyraqChat } from "@/components/ShyraqChat";
import { useGuideVoice } from "@/hooks/useGuideVoice";
import { expandInto } from "@/lib/motion";
import shyraqFlame from "@/assets/companions/shyraq-flame.webp";
import { shyrakShell } from "@/lib/shell";
import { Bookser } from "@/shyrak/Bookser";

function GoalRing({ done, goal, label }: { done: number; goal: number; label: string }) {
  const share = Math.min(1, goal ? done / goal : 0);
  const r = 34, length = 2 * Math.PI * r;
  return <svg className="goal-ring" viewBox="0 0 80 80" width="80" height="80" role="img" aria-label={label}>
    <circle cx="40" cy="40" r={r} className="goal-ring-track" />
    <circle cx="40" cy="40" r={r} className="goal-ring-fill" strokeDasharray={`${length * share} ${length}`} transform="rotate(-90 40 40)" />
    <text x="40" y="40" dy=".35em" textAnchor="middle" aria-hidden="true">{done}</text>
  </svg>;
}

export default function HomePage() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const profileId = new URLSearchParams(useSearch()).get("profile") ?? "";
  const { profile, sessions, achievements, unavailable } = useReader(profileId);
  const { language } = useGuidePreferences();
  const c = HOME[language] ?? HOME.ru;
  const toast = useToast();
  const { books: shelf, unavailable: loadFailed } = useShelfBooks(user?.uid, language);
  const books = shelf ?? (loadFailed ? [] : null);
  const [reward, closeReward] = useRewardMoment(profile, achievements, language);
  const firstRun = useMemo(() => { try { return readFirstRun(localStorage, profileId); } catch { return null; } }, [profileId]);
  const path = useMemo(() => profile && books && sessions
    ? readingPath({ books: startedCopies(books, sessions), sessions: sessions.filter(s => s.language === language), profile, missionBookId: missionActive(firstRun) ? firstRun?.bookId : null }) : null,
  [books, sessions, profile, firstRun, language]);
  const byId = useMemo(() => new Map((books ?? []).flatMap(book => [book, ...(book.copies ?? [])]).map(book => [book.id, book])), [books]);
  const guideVoice = useGuideVoice();
  const currentTitle = path?.find(node => node.state === "current" && node.reason === "open")?.title;
  /** Talking with Shyraq starts here too: tap him, his bubble or the button under it. */
  const chat = useShyraqChat({ language, profileId, readingLight: readingLight(profile?.totalWords), voice: guideVoice, title: currentTitle });

  if (unavailable) return <ReaderUnavailable />;
  if (!profile || !sessions || !achievements) return <ChildSkeleton cards={3} />;

  const now = new Date();
  const today = readToday(sessions, dayKey(now));
  const goal = dailyGoalMinutes(profile.age);
  const streak = liveStreak(profile, now);
  const week = readingWeek(sessions, profile, now);
  const current = path?.find(node => node.state === "current") ?? null;
  const currentBook = current ? byId.get(current.bookId) : undefined;
  const closest = nextBadge(badgeProgress(profile, sessions, achievements));
  const neverRead = !profile.totalWords && !sessions.length;
  const open = (node: PathNode, from?: HTMLElement | null) => {
    if (node.block) {
      toast({ icon: "📘", title: LIBRARY_COPY[language].chooseAge, description: PICK_BLOCK_MESSAGE[node.block][language] });
      return;
    }
    // The cover on the card (or the stop on the path) grows into the book that opens.
    expandInto(from, () => navigate(`/read/${node.bookId}?profile=${encodeURIComponent(profile.id)}`));
  };
  const started = !!current && (current.percent > 0 || current.reason === "open");

  return <IllustrationAgeProvider value={readerIllustrationBand(profile.age)}>
    <main lang={language} className="world-shell child-shell home-shell">
      <ChildBar profile={profile} />
      <ShyraqSays id="home-title" title={c.hello(profile.name)} mood={today.minutes >= goal ? "celebrate" : "hello"}
        voice={{ subscribeVoiceLevel: guideVoice.subscribeVoiceLevel, playing: guideVoice.playing }} talk={chat}
        action={<button type="button" className="talk-pill home-talk shyraq-chat-trigger" onClick={chat.open}>
          <Mic size={20} strokeWidth={2.4} aria-hidden="true" />{chat.label}
        </button>}>
        <p className="home-line">{neverRead ? c.firstDay : today.minutes >= goal ? c.goalDone : c.goalLeft(goal - today.minutes)}</p>
      </ShyraqSays>
      {chat.sheet}

      {path === null ? <span className="skeleton skeleton-card home-continue-skeleton" role="status" aria-label={CHILD_NAV[language].loading} />
        : current && <button type="button" className="kid-card home-continue" data-mission={current.reason === "mission" || undefined}
          onClick={event => open(current, event.currentTarget.querySelector<HTMLElement>(".home-continue-cover"))}>
          <span className="home-continue-cover">{currentBook && <BookJacket book={currentBook} sizes="(min-width: 40rem) 40vw, 8rem" />}</span>
          <span className="home-continue-copy">
            <span className="pill-tag">{current.reason === "mission" ? c.mission : started ? c.continueKicker : c.startKicker}</span>
            <strong>{current.title}</strong>
            {started && <span className="home-meter" aria-hidden="true"><i style={{ width: `${Math.max(4, current.percent)}%` }} /></span>}
            {started && <span className="kid-card-meta">{c.read(current.percent)}</span>}
          </span>
          <span className="home-continue-go world-primary" aria-hidden="true">{started ? c.continue : c.start}<ArrowRight size={22} strokeWidth={2.6} /></span>
        </button>}

      <section className="home-today" aria-label={c.today}>
        <div className="kid-card home-goal">
          <GoalRing done={today.minutes} goal={goal} label={`${c.goalLabel}: ${c.goal(today.minutes, goal)}`} />
          <div className="home-today-copy"><h2 className="kid-card-title">{c.goalLabel}</h2><p className="kid-card-meta" aria-hidden="true">{c.goal(today.minutes, goal)}</p></div>
        </div>
        <div className="kid-card home-streak" data-alive={streak > 0 || undefined}>
          <span className="streak-flame" aria-hidden="true"><Flame size={30} strokeWidth={2.4} fill="currentColor" /><b>{streak}</b></span>
          <div className="home-today-copy">
            <h2 className="kid-card-title">{c.streak}</h2>
            <p className="kid-card-meta">{streak > 0 ? c.streakDays(dayCount(language, streak)) : c.streakNone}</p>
            <ol className="week-dots" aria-hidden="true">
              {week.map(d => <li key={d.key} data-read={d.read || undefined} data-today={d.today || undefined}>{(WEEKDAYS[language] ?? WEEKDAYS.ru)[d.weekday]}</li>)}
            </ol>
          </div>
        </div>
      </section>

      <section className="home-path" aria-labelledby="home-path-title">
        <div className="section-heading">
          <h2 id="home-path-title">{c.path}</h2>
          <p>{c.pathHint}</p>
        </div>
        {path === null ? <div className="path-skeleton" role="status" aria-label={CHILD_NAV[language].loading}>{[0, 1, 2].map(i => <span key={i} className="skeleton skeleton-node" data-lane={i} />)}</div>
          : path.length ? <ReadingPath nodes={path} books={byId} onOpen={open} labels={{ done: c.done, current: c.current, next: c.next, read: c.read }} />
          : <div className="kid-card empty-state">
              {shyrakShell ? <Bookser readingLight={readingLight(profile.totalWords)} size={96} mood="hello" /> : <img src={shyraqFlame} width={96} height={96} alt="" loading="lazy" />}
              <h3>{c.emptyTitle}</h3><p>{c.emptyText}</p>
              <Link href={`/library?profile=${encodeURIComponent(profile.id)}`} className="world-secondary">{c.toBooks}</Link>
            </div>}
      </section>

      {closest && <Link href={`/progress?profile=${encodeURIComponent(profile.id)}`} className="kid-card home-badge">
        <span className="kid-card-art"><BookserIcon value={BADGE_ICON[closest.id] ?? "star"} size={56} /></span>
        <span className="home-badge-copy">
          <span className="pill-tag">{c.nextBadge}</span>
          <strong>{(BADGE_COPY[closest.id]?.[language] ?? BADGE_COPY[closest.id]?.ru)?.title}</strong>
          <span className="kid-meter" aria-hidden="true"><i style={{ width: `${Math.round(closest.value / closest.target * 100)}%` }} /></span>
          <span className="kid-card-meta">{closest.value} / {unitCount(language, closest.unit, closest.target)}</span>
        </span>
        <ArrowRight className="home-badge-go" size={22} aria-label={c.toProgress} />
      </Link>}

      <ChildTabBar profileId={profile.id} current="home" />
      <RewardSheet reward={reward} onClose={closeReward} />
    </main>
  </IllustrationAgeProvider>;
}
