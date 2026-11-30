import { useEffect } from "react";
import { Route, Switch, Redirect } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { bookserRedirect } from "@/lib/appAddress";
import { ToastProvider } from "@/components/Toast";
import { FamilyReaders } from "@/components/FamilyReaders";
import LandingPage from "@/pages/LandingPage";
import ProfileSelectPage from "@/pages/ProfileSelectPage";
import LibraryPage from "@/pages/LibraryPage";
import ReadingPage from "@/pages/ReadingPage";
import DashboardPage from "@/pages/DashboardPage";
import MathPage from "@/pages/MathPage";
import ArenaPage from "@/pages/ArenaPage";
import { InstallPrompt } from "@/components/InstallPrompt";
import pagePal from "@/assets/avatars/page-pal.webp";

export default function App() {
  const { user, loading } = useAuth();
  const destination = bookserRedirect(window.location, loading, user);
  useEffect(() => {
    if (destination) window.location.replace(destination);
  }, [destination]);

  if (loading || destination) {
    return (
      <div className="bookser-loading" role="status">
        <img src={pagePal} width={68} height={68} alt="" />
        <span>Открываем Bookser…</span>
      </div>
    );
  }

  return (
    <ToastProvider>
      {user ? (
        <FamilyReaders key={user.uid} uid={user.uid}>
          <Switch>
            <Route path="/profiles" component={ProfileSelectPage} />
            <Route path="/library" component={LibraryPage} />
            <Route path="/read/:bookId" component={ReadingPage} />
            <Route path="/math" component={MathPage} />
            <Route path="/arena" component={ArenaPage} />
            <Route path="/dashboard" component={DashboardPage} />
            <Route><Redirect to="/profiles" /></Route>
          </Switch>
          <InstallPrompt />
        </FamilyReaders>
      ) : (
        <LandingPage />
      )}
    </ToastProvider>
  );
}
