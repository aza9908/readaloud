import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { WebUpdate } from "./components/WebUpdate";
import { Route, Switch, Redirect, useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";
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
  if (isIOSApp) return <InternalSession replay={replay}>{children}</InternalSession>;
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
  const [launch, setLaunch] = useState(() => startWithIntro(window.location));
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
  // Без подписки дальше экрана подписки не пройти, но только в iOS-приложении:
  // на сайте и без ключа RevenueCat access всегда "open".
  const { access, refresh, markSubscribed } = useSubscription(user?.uid ?? null);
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
  return (
    <ToastProvider>
      {user && (access === "locked" || access === "unreachable") ? (
        <ParentAccessProvider key={user.uid} uid={user.uid}>
          <PaywallPage user={user} unreachable={access === "unreachable"} onSubscribed={markSubscribed} onRetry={refresh} />
        </ParentAccessProvider>
      ) : user ? (
        <ParentAccessProvider key={user.uid} uid={user.uid}>
        <FamilyReaders uid={user.uid}>
          <SignInParentStep signedIn={!user.isAnonymous} replay={replay}>
          <Switch>
            <Route path="/profiles" component={ProfileSelectPage} />
            <Route path="/home"><Suspense fallback={<ChildSkeleton cards={3} />}><HomePage /></Suspense></Route>
            <Route path="/library" component={LibraryPage} />
            <Route path="/heroes"><Suspense fallback={<ChildSkeleton cards={2} />}><HeroesPage /></Suspense></Route>
            <Route path="/progress"><Suspense fallback={<ChildSkeleton cards={3} />}><ProgressPage /></Suspense></Route>
            <Route path="/read/:bookId/:mode"><Suspense fallback={<ChildSkeleton cards={1} />}><BookModePage /></Suspense></Route>
            <Route path="/read/:bookId" component={ReadingPage} />
            <Route path="/math"><Redirect to={shelf} /></Route>
            <Route path="/arena"><Suspense fallback={<ChildSkeleton cards={2} />}><ArenaPage /></Suspense></Route>
            <Route path="/dashboard" component={DashboardPage} />
            <Route path="/credits"><Suspense fallback={null}><CreditsPage /></Suspense></Route>
            <Route><Redirect to="/profiles" /></Route>
          </Switch>
          </SignInParentStep>
          {!isNativeApp && <InstallPrompt />}
        </FamilyReaders>
        </ParentAccessProvider>
      ) : (
        <LandingPage auth={auth} replay={replay} />
      )}
    </ToastProvider>
  );
}
