import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { WebUpdate } from "./components/WebUpdate";
import { Route, Switch, Redirect } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { useSubscription } from "@/hooks/useSubscription";
import { isNativeApp } from "@/lib/platform";
import { bookserRedirect } from "@/lib/appAddress";
import { ToastProvider } from "@/components/Toast";
import { FamilyReaders, useFamilyReaders } from "@/components/FamilyReaders";
import { ParentAccessProvider, useParentAccess } from "@/components/ParentAccess";
import { ParentGate } from "@/components/ParentGate";
import { needsSetupAtSignIn } from "@/lib/parentGate";
import LandingPage from "@/pages/LandingPage";
import PaywallPage from "@/pages/PaywallPage";
import ProfileSelectPage from "@/pages/ProfileSelectPage";
import LibraryPage from "@/pages/LibraryPage";
import ReadingPage from "@/pages/ReadingPage";
import DashboardPage from "@/pages/DashboardPage";
import GuestTransferPage, { guestAlreadyMoved, stayOnLegacy } from "@/pages/GuestTransferPage";
import LocalGuestTransferPage from "@/pages/LocalGuestTransferPage";
import { LOCAL_DATA } from "@/lib/localData";
import { transferPath, bookserOrigin, oldBookserHost } from "@/lib/appAddress";
import { InstallPrompt } from "@/components/InstallPrompt";
import { GuidePreferences, useGuidePreferences } from "@/components/GuidePreferences";
import { ChildSkeleton } from "@/components/ChildShell";
import pagePal from "@/assets/avatars/page-pal.webp";

const CreditsPage = lazy(() => import("@/pages/CreditsPage"));
// The child's tabs beside the library load on first visit; the skeleton keeps their shape meanwhile.
const HomePage = lazy(() => import("@/pages/HomePage"));
const HeroesPage = lazy(() => import("@/pages/HeroesPage"));
const ProgressPage = lazy(() => import("@/pages/ProgressPage"));

/**
 * Шаг «Придумайте родительский код» сразу после первого входа через Google,
 * Apple или Telegram, до экрана читателей: иначе ребёнок получает телефон уже
 * с доступом родителя. Окно не закрывается, пока код не задан.
 */
function SignInParentStep({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  const { profiles } = useFamilyReaders();
  const { access } = useParentAccess();
  if (signedIn && (access === undefined || profiles === null)) {
    return <div className="bookser-loading" role="status"><img src={pagePal} width={68} height={68} alt="" /></div>;
  }
  if (needsSetupAtSignIn({ signedIn, pinHash: access?.pinHash, profileCount: profiles?.length ?? null })) {
    return <div className="world-shell profile-shell"><ParentGate purpose="setup" /></div>;
  }
  return <>{children}</>;
}

export default function App() {
  return <GuidePreferences><WebUpdate /><AppContent /></GuidePreferences>;
}

function AppContent() {
  const { language } = useGuidePreferences();
  const { user, loading } = useAuth();
  // Без подписки дальше экрана подписки не пройти, но только в iOS-приложении:
  // на сайте и без ключа RevenueCat access всегда "open".
  const { access, refresh, markSubscribed } = useSubscription(user?.uid ?? null);
  const destination = bookserRedirect(window.location, loading, user, !LOCAL_DATA && stayOnLegacy(), guestAlreadyMoved(user?.uid));
  useEffect(() => {
    if (destination) window.location.replace(destination);
  }, [destination]);

  if (loading || destination || access === "checking") {
    return (
      <div className="bookser-loading" role="status">
        <img src={pagePal} width={68} height={68} alt="" />
        <span>{{ ru: "Открываем Bookser…", kk: "Bookser ашылып жатыр…", en: "Opening Bookser…" }[language]}</span>
      </div>
    );
  }

  if (window.location.pathname === transferPath && [bookserOrigin, "https://" + oldBookserHost].includes(window.location.origin)) {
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
          <SignInParentStep signedIn={!user.isAnonymous}>
          <Switch>
            <Route path="/profiles" component={ProfileSelectPage} />
            <Route path="/home"><Suspense fallback={<ChildSkeleton cards={3} />}><HomePage /></Suspense></Route>
            <Route path="/library" component={LibraryPage} />
            <Route path="/heroes"><Suspense fallback={<ChildSkeleton cards={2} />}><HeroesPage /></Suspense></Route>
            <Route path="/progress"><Suspense fallback={<ChildSkeleton cards={3} />}><ProgressPage /></Suspense></Route>
            <Route path="/read/:bookId" component={ReadingPage} />
            <Route path="/math"><Redirect to={shelf} /></Route>
            <Route path="/arena"><Redirect to={shelf} /></Route>
            <Route path="/dashboard" component={DashboardPage} />
            <Route path="/credits"><Suspense fallback={null}><CreditsPage /></Suspense></Route>
            <Route><Redirect to="/profiles" /></Route>
          </Switch>
          </SignInParentStep>
          {!isNativeApp && <InstallPrompt />}
        </FamilyReaders>
        </ParentAccessProvider>
      ) : (
        <LandingPage />
      )}
    </ToastProvider>
  );
}
