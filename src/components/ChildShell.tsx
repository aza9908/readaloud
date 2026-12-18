/**
 * The child's shell: the sticky header every child screen shares, the bottom tab bar
 * (Дом / Книги / Герои / Успехи) and the data a child screen needs to draw itself.
 * The reading screen has neither: it owns the whole screen while a child reads.
 * The parent area stays behind «Я родитель» on the profiles screen, never in this tab bar.
 */
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link, useLocation } from "wouter";
import { BookOpen, ChevronLeft, Flame, House, Medal, Plus, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { getAchievements, getProfile, getSessions } from "@/lib/firestore";
import { childTabs, liveStreak, readingStreak, TAB_LABEL, TAB_PATH, type ChildTab } from "@/lib/childHome";
import { CHILD_NAV, HOME, dayCount } from "@/lib/childCopy";
import { prefersReducedMotion } from "@/lib/motion";
import type { Achievement, ChildProfile, ReadingSession } from "@/lib/types";
import { ProfileAvatar } from "./ProfileAvatar";
import { GuideSettingsButton, useGuidePreferences } from "./GuidePreferences";
import { ShyraqSays } from "./ShyraqSays";
import { QuickAdd, type QuickAddHandle } from "./QuickAdd";
import { quickAddCopy } from "@/lib/quickAddCopy";
import { shyrakShell } from "@/lib/shell";

const ICONS: Record<ChildTab, typeof House> = { home: House, library: BookOpen, heroes: Sparkles, progress: Medal };

/**
 * The header of every child screen: back to the readers, who is reading, the streak and settings.
 * One button family: 44 px, round (the back button a pill where its word fits), a hairline border
 * and a soft shadow. The theme switch lives in the settings sheet, so a child's header stays calm.
 */
export function ChildBar({ profile, sessions }: { profile: ChildProfile; sessions?: ReadingSession[] | null }) {
  const [, navigate] = useLocation();
  const { language } = useGuidePreferences();
  const streak = sessions ? readingStreak(sessions, profile) : liveStreak(profile, new Date());
  const streakLabel = HOME[language].streakDays(dayCount(language, streak));
  return <header className="world-bar library-bar child-bar" lang={language}>
    <button type="button" className="bar-link library-back" onClick={() => navigate("/profiles")}><ChevronLeft size={22} aria-hidden="true" /><span>{CHILD_NAV[language].readers}</span></button>
    <div className="library-reader"><ProfileAvatar profileId={profile.id} value={profile.avatar} size={34} language={language} /><span>{profile.name}</span></div>
    <div className="bar-actions">
      {streak > 0 && <span className="bar-streak" role="img" aria-label={streakLabel} title={streakLabel}>
        <Flame size={20} strokeWidth={2.4} fill="currentColor" aria-hidden="true" /><b aria-hidden="true">{streak}</b>
      </span>}
      <GuideSettingsButton />
    </div>
  </header>;
}

/**
 * Bottom tabs. Links, not buttons: each tab is a place with its own address, and the library
 * also offers quick access to rewards and activities without leaving the shelf.
 */
export function ChildTabBar({ profileId, current, addRef, onAdded }: {
  profileId: string; current: ChildTab;
  /** Home's own photo / text / file buttons open the same sheet as «+». */
  addRef?: RefObject<QuickAddHandle>; onAdded?: () => void;
}) {
  const { language } = useGuidePreferences();
  const ownRef = useRef<QuickAddHandle>(null);
  const add = addRef ?? ownRef;
  const labels = TAB_LABEL[language] ?? TAB_LABEL.ru;
  return <><nav className="child-tabs" lang={language} aria-label={CHILD_NAV[language].sections}>
    <ul data-add={shyrakShell || undefined}>
      {childTabs.map(tab => {
        const Icon = ICONS[tab];
        return <Fragment key={tab}>{shyrakShell && tab === "heroes" && <li>
          <button type="button" className="child-tab child-add" onClick={() => add.current?.choose()}>
            <span className="child-tab-icon" aria-hidden="true"><Plus size={30} strokeWidth={3} /></span>
            <span className="child-tab-label">{quickAddCopy[language].plus}</span>
          </button>
        </li>}<li>
          <Link href={`${TAB_PATH[tab]}?profile=${encodeURIComponent(profileId)}`} className="child-tab" data-tab={tab}
            aria-current={tab === current ? "page" : undefined}
            onClick={event => {
              // A second tap on the current tab brings its controls back without adding a history entry.
              if (tab === current) event.preventDefault();
              window.scrollTo({ top: 0, behavior: tab === current && !prefersReducedMotion() ? "smooth" : "auto" });
            }}>
            <span className="child-tab-icon" aria-hidden="true"><Icon size={24} strokeWidth={2.4} /></span>
            <span className="child-tab-label">{labels[tab]}</span>
          </Link>
        </li></Fragment>;
      })}
    </ul>
  </nav>
  {shyrakShell && <QuickAdd ref={add} profileId={profileId} onAdded={onAdded} />}</>;
}

export interface ReaderData {
  profile: ChildProfile | null;
  sessions: ReadingSession[] | null;
  achievements: Achievement[] | null;
  unavailable: boolean;
  setProfile: (update: (current: ChildProfile | null) => ChildProfile | null) => void;
  reload: () => void;
}

/** Profile, sessions and badges of one reader, loaded together for a child screen. */
export function useReader(profileId: string): ReaderData {
  const { user } = useAuth();
  const [profile, setProfileState] = useState<ChildProfile | null>(null);
  const [sessions, setSessions] = useState<ReadingSession[] | null>(null);
  const [achievements, setAchievements] = useState<Achievement[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!user || !profileId) return;
    let active = true;
    setUnavailable(false);
    void getProfile(user.uid, profileId).then(p => {
      if (!active) return;
      setProfileState(p);
      setUnavailable(!p);
    }).catch(() => { if (active && !document.hidden) setUnavailable(true); });
    void getSessions(user.uid, profileId).then(rows => { if (active) setSessions(rows); }).catch(() => { if (active) setSessions([]); });
    void getAchievements(user.uid, profileId).then(rows => { if (active) setAchievements(rows); }).catch(() => { if (active) setAchievements([]); });
    return () => { active = false; };
  }, [user, profileId, attempt]);
  const setProfile = useCallback((update: (current: ChildProfile | null) => ChildProfile | null) => setProfileState(update), []);
  return { profile, sessions, achievements, unavailable, setProfile, reload: () => setAttempt(n => n + 1) };
}

/** A child screen whose reader could not be opened: say so and offer the way back. */
export function ReaderUnavailable() {
  const [, navigate] = useLocation();
  const { language } = useGuidePreferences();
  const labels = CHILD_NAV[language];
  return <main className="world-shell child-shell">
    <ShyraqSays id="reader-missing" title={labels.unavailable} mood="encourage">
      <button className="world-secondary" onClick={() => navigate("/profiles")}>{labels.back}</button>
    </ShyraqSays>
  </main>;
}

/** Skeleton of a child screen: the header, Shyraq's bubble and two cards, shaped like the real thing. */
export function ChildSkeleton({ cards = 2, children }: { cards?: number; children?: ReactNode }) {
  const { language } = useGuidePreferences();
  return <div className="world-shell child-shell" role="status" aria-label={CHILD_NAV[language].loading}>
    <div className="skeleton-bar"><span className="skeleton skeleton-pill" /><span className="skeleton skeleton-round" /><span className="skeleton skeleton-round" /></div>
    <div className="skeleton-says"><span className="skeleton skeleton-sun" /><span className="skeleton skeleton-bubble" /></div>
    {Array.from({ length: cards }).map((_, i) => <span key={i} className="skeleton skeleton-card" />)}
    {children}
  </div>;
}
