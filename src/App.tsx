import { Route, Switch, Redirect } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { useSubscription } from "@/hooks/useSubscription";
import { ToastProvider } from "@/components/Toast";
import LandingPage from "@/pages/LandingPage";
import PaywallPage from "@/pages/PaywallPage";
import ProfileSelectPage from "@/pages/ProfileSelectPage";
import LibraryPage from "@/pages/LibraryPage";
import ReadingPage from "@/pages/ReadingPage";
import DashboardPage from "@/pages/DashboardPage";
import MathPage from "@/pages/MathPage";
import ArenaPage from "@/pages/ArenaPage";
import { InstallPrompt } from "@/components/InstallPrompt";
import { isNativeApp } from "@/lib/platform";

function Splash() {
  return (
    <div className="min-h-dvh grid place-items-center">
      <div className="text-6xl animate-float">📖</div>
    </div>
  );
}

export default function App() {
  const { user, loading } = useAuth();
  // Жёсткий пейвол: в iOS-приложении без подписки дальше экрана подписки не
  // пройти. В браузере и без ключа RevenueCat access всегда "open".
  const { access, refresh, markSubscribed } = useSubscription(user);

  if (loading) return <Splash />;

  return (
    <ToastProvider>
      {!user ? (
        <LandingPage />
      ) : access === "checking" ? (
        <Splash />
      ) : access === "locked" || access === "unreachable" ? (
        <PaywallPage
          user={user}
          unreachable={access === "unreachable"}
          onSubscribed={markSubscribed}
          onRetry={refresh}
        />
      ) : (
        <>
          <Switch>
            <Route path="/profiles" component={ProfileSelectPage} />
            <Route path="/library" component={LibraryPage} />
            <Route path="/read/:bookId" component={ReadingPage} />
            <Route path="/math" component={MathPage} />
            <Route path="/arena" component={ArenaPage} />
            <Route path="/dashboard" component={DashboardPage} />
            <Route><Redirect to="/profiles" /></Route>
          </Switch>
          {/* «Добавить на экран Домой» — только для сайта: в приложении из
              App Store такая подсказка неуместна. */}
          {!isNativeApp && <InstallPrompt />}
        </>
      )}
    </ToastProvider>
  );
}
