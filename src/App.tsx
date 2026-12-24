import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { WebUpdate } from "./components/WebUpdate";
import { Route, Switch, Redirect, useLocation, useSearch } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { freeDestination } from "@/lib/freeReading";
import { classPath } from "@/lib/classEntry";
import { useSubscription } from "@/hooks/useSubscription";
import { isIOSApp, isNativeApp } from "@/lib/platform";
import { InternalSession } from "@/components/InternalSession";
import { bookserRedirect } from "@/lib/appAddress";
import { ToastProvider } from "@/components/Toast";
import { FamilyReaders, useFamilyReaders } from "@/components/FamilyReaders";
import { ParentAccessProvider, useParentAccess } from "@/components/ParentAccess";
import { ParentGate } from "@/components/ParentGate";
import { needsSetupAtSignIn } from "@/lib/parentGate";
import LandingPage from "@/pages/LandingPage";
import PaywallPage from "@/pages/PaywallPage";
import ProfileSelectPage, { ReaderWelcome } from "@/pages/ProfileSelectPage";
import LibraryPage from "@/pages/LibraryPage";
import ReadingPage from "@/pages/ReadingPage";
import DashboardPage from "@/pages/DashboardPage";
import GuestTransferPage, { guestAlreadyMoved, stayOnLegacy } from "@/pages/GuestTransferPage";
import LocalGuestTransferPage from "@/pages/LocalGuestTransferPage";
import { LOCAL_DATA } from "@/lib/localData";
import { transferPath, bookserOrigin, oldBookserHost } from "@/lib/appAddress";
import { InstallPrompt } from "@/components/InstallPrompt";
import { GuidePreferences } from "@/components/GuidePreferences";
import { ChildSkeleton } from "@/components/ChildShell";
import { shyrakShell } from "@/lib/shell";
import { markChildArea } from "@/lib/appearance";
import { WordTooltip } from "@/shyrak/WordTooltip";
import IntroStory from "@/shyrak/IntroStory";
import { markIntroSeen, startWithIntro } from "@/shyrak/state";

const FreeShelf = lazy(() => import("@/pages/FreeShelf"));
const ClassroomAccess = lazy(() => import("@/pages/ClassroomAccess"));
const CreditsPage = lazy(() => import("@/pages/CreditsPage"));
// The child's tabs beside the library load on first visit; the skeleton keeps their shape meanwhile.
// The default campfire shell draws its own home (src/shyrak); VITE_SHELL=classic keeps the old one.
const HomePage = lazy(() => shyrakShell ? import("@/shyrak/ShyrakHome") : import("@/pages/HomePage"));
const HeroesPage = lazy(() => import("@/pages/HeroesPage"));
const ProgressPage = lazy(() => import("@/pages/ProgressPage"));
const ArenaPage = lazy(() => import("@/pages/ReadingArena"));
// Listening to Bookser or reading alone: a light page, loaded the first time a child picks it.
const BookModePage = lazy(() => import("@/pages/BookModePage"));

/**
 * Шаг «Придумайте родительский код» сразу после первого входа через Google,
 * Apple или Telegram, до экрана читателей: иначе ребёнок получает телефон уже
 * с доступом родителя. Окно не закрывается, пока код не задан.
 */
function SignInParentStep({ signedIn, children, replay }: { signedIn: boolean; children: ReactNode; replay: () => void }) {
  const { profiles } = useFamilyReaders();
  const { access } = useParentAccess();
  const [, navigate] = useLocation();
  if (isIOSApp) return <InternalSession replay={replay}
    onTeacher={signedIn && LOCAL_DATA ? () => navigate("/classroom") : undefined}>{children}</InternalSession>;
  if (signedIn && access === null) return <ParentGate purpose="setup" />;
  if (signedIn && (access === undefined || profiles === null)) return <ReaderWelcome />;
  if (needsSetupAtSignIn({ signedIn, pinHash: access?.pinHash, profileCount: profiles?.length ?? null })) {
    return <div className="world-shell profile-shell"><ParentGate purpose="setup" /></div>;
  }
  return <>{children}</>;
}

export default function App() {
  const [path, navigate] = useLocation();
  const query = new URLSearchParams(location.search);
  const lang = query.get("lang");
  // Native readers choose a story first. The movie stays available on request.
  const [launch, setLaunch] = useState(() =>
    !(isIOSApp && import.meta.env.VITE_IOS_STOREKIT_MONTHLY === "1") && startWithIntro(window.location));
  const story = <IntroStory locale={lang === "kk" || lang === "en" || lang === "ru" ? lang : undefined}
    onDone={() => {
      markIntroSeen();
      setLaunch(false);
      if (path === "/intro") navigate(query.get("from") === "profiles" ? "/profiles" : "/", { replace: true });
    }} />;
  return <GuidePreferences><WebUpdate /><ShellTheme />{path === "/intro"
    ? story
    : <AppContent launchStory={launch && (path === "/" || (isIOSApp && path === "/index.html")) ? story : null}
        replay={() => navigate("/intro")} />}</GuidePreferences>;
}

/** Child screens get the campfire look in the default shell; the landing and parent area keep theirs. */
function ShellTheme() {
  const [path] = useLocation();
  useEffect(() => { markChildArea(path); }, [path]);
  return shyrakShell && path.startsWith("/read/") ? <WordTooltip /> : null;
}

function AppContent({ launchStory, replay }: { launchStory: ReactNode; replay: () => void }) {
  const auth = useAuth();
  const { user, loading } = auth;
  const [path, navigate] = useLocation();
  const { access, refresh, markSubscribed } = useSubscription(user?.uid ?? null);
  const search = useSearch();
  const destination = bookserRedirect(window.location, loading, user, !LOCAL_DATA && stayOnLegacy(), guestAlreadyMoved(user?.uid));
  useEffect(() => {
    if (destination) window.location.replace(destination);
  }, [destination]);

  // Restore the session during the film. Skip is usable from frame one,
  // without waiting for Firebase or starting a second welcome dialog.
  if (launchStory) return <>{launchStory}</>;

  // Keep the ordinary welcome screen mounted during sign-in. Deep links
  // show only public chrome until the account and entitlement are known.
  const pending = loading || !!destination || access === "checking";
  const atWelcome = window.location.pathname === "/" || (isIOSApp && window.location.pathname === "/index.html");
  if (pending && (user || destination || !atWelcome)) return <ReaderWelcome />;

  if (!pending && window.location.pathname === transferPath && [bookserOrigin, "https://" + oldBookserHost].includes(window.location.origin)) {
    return LOCAL_DATA ? <LocalGuestTransferPage /> : <GuestTransferPage user={user} />;
  }
  const shelf = new URLSearchParams(window.location.search).has("profile") ? "/library" + window.location.search : "/profiles";
  const limited = access === "locked" || access === "unreachable";
  const free = limited && isIOSApp && import.meta.env.VITE_IOS_STOREKIT_MONTHLY === "1";
  const classroom = LOCAL_DATA && classPath(path, new URLSearchParams(search));
  // A signed-in educator can manage a class after their own PIN without
  // claiming guardianship. This branch never mounts child reading routes.
  const teacherOnly = isIOSApp && classroom && path === "/classroom" && user && !user.isAnonymous;
  const classScreen = classroom && user ? <Suspense fallback={<ReaderWelcome />}>
    <ClassroomAccess anonymous={user.isAnonymous} key={path + "?" + search} />
  </Suspense> : null;
  const offer = user && limited ? <PaywallPage user={user} unreachable={access === "unreachable"}
    onSubscribed={markSubscribed} onRetry={refresh}
    onFree={free ? () => navigate(shelf === "/profiles" ? "/" : shelf, { replace: true }) : undefined}
    onClassroom={free && LOCAL_DATA ? () => navigate(user.isAnonymous ? "/profiles?class=1" : "/classroom") : undefined} /> : null;
  return (
    <ToastProvider>
      {user ? (
        <ParentAccessProvider key={user.uid} uid={user.uid}>
        {limited && !free ? offer : teacherOnly ? classScreen :
        <FamilyReaders uid={user.uid}>
          <SignInParentStep signedIn={!user.isAnonymous} replay={replay}>
          {classScreen ? classScreen : free ? <FreeRoutes path={path} offer={offer} /> :
          <Switch>
            <Route path="/profiles"><ProfileSelectPage /></Route>
            <Route path="/pro"><Redirect to={shelf} /></Route>
            <Route path="/home"><Suspense fallback={<ChildSkeleton cards={3} />}><HomePage /></Suspense></Route>
            <Route path="/library" component={LibraryPage} />
            <Route path="/heroes"><Suspense fallback={<ChildSkeleton cards={2} />}><HeroesPage /></Suspense></Route>
            <Route path="/progress"><Suspense fallback={<ChildSkeleton cards={3} />}><ProgressPage /></Suspense></Route>
            <Route path="/read/:bookId/:mode"><Suspense fallback={<ChildSkeleton cards={1} />}><BookModePage /></Suspense></Route>
            <Route path="/read/:bookId"><ReadingPage /></Route>
            <Route path="/math"><Redirect to={shelf} /></Route>
            <Route path="/arena"><Suspense fallback={<ChildSkeleton cards={2} />}><ArenaPage /></Suspense></Route>
            <Route path="/dashboard" component={DashboardPage} />
            <Route path="/credits"><Suspense fallback={null}><CreditsPage /></Suspense></Route>
            <Route><Redirect to="/profiles" /></Route>
          </Switch>}
          </SignInParentStep>
          {!isNativeApp && <InstallPrompt />}
        </FamilyReaders>}
        </ParentAccessProvider>
      ) : (
        <LandingPage auth={auth} replay={replay} />
      )}
    </ToastProvider>
  );
}

// Check every navigation, including a restored link or expiry of a subscription mid-book.
function FreeRoutes({ path, offer }: { path: string; offer: ReactNode }) {
  const { profiles } = useFamilyReaders();
  const parent = useParentAccess();
  const [, navigate] = useLocation();
  const id = new URLSearchParams(useSearch()).get("profile");
  // Native profiles poll every 2.5 s. The server may have committed a new
  // profile before the first snapshot containing it reaches this screen.
  const [createdId, setCreatedId] = useState<string>();
  useEffect(() => {
    if (createdId && profiles?.some(profile => profile.id === createdId)) setCreatedId(undefined);
  }, [profiles, createdId]);
  const destination = freeDestination(path);
  const profile = profiles?.find(p => p.id === id);
  const back = profile ? "/library?profile=" + encodeURIComponent(profile.id) : "/";
  // A saved paid URL or an expired entitlement must never turn a child's
  // session into a sales screen. Only the explicit, PIN-gated parent area
  // can display plans, restore purchases or manage the account.
  if (destination === "restricted") return <Redirect to={back} replace />;
  if (destination === "parent") return parent.unlocked ? <>{offer}</>
    : <ParentGate purpose="dashboard" onCancel={() => navigate(back, { replace: true })} />;
  if (destination === "profiles") return <ProfileSelectPage onFreeProfileCreated={setCreatedId} />;
  if (destination === "credits") return <Suspense fallback={null}><CreditsPage /></Suspense>;
  if (!profiles) return <ReaderWelcome />;
  if (destination === "shelf") {
    // For a sole reader we can open a story in a single tap. Never guess
    // which sibling is using a shared device or accept a stale family ID.
    const reader = profile ?? (!id && profiles.length === 1 ? profiles[0] : undefined);
    return <Suspense fallback={<ChildSkeleton cards={3} />}>
      <FreeShelf profileId={reader?.id ?? (id === createdId ? createdId : undefined)} profile={reader} />
    </Suspense>;
  }
  if (!id || (createdId !== id && !profile)) return <Redirect to="/profiles" replace />;
  if (destination === "aloud") return <ReadingPage freeReading />;
  return <Suspense fallback={<ChildSkeleton cards={3} />}>
    <Route path="/read/:bookId/:mode"><BookModePage key={path + "?" + id} knownProfile={profile} /></Route>
  </Suspense>;
}
