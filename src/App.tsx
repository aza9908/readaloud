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
import GuestTransferPage, { guestAlreadyMoved, stayOnLegacy } from "@/pages/GuestTransferPage";
import LocalGuestTransferPage from "@/pages/LocalGuestTransferPage";
import { LOCAL_DATA } from "@/lib/localData";
import { transferPath, bookserOrigin, oldBookserHost } from "@/lib/appAddress";
import { InstallPrompt } from "@/components/InstallPrompt";
import { GuidePreferences } from "@/components/GuidePreferences";
import pagePal from "@/assets/avatars/page-pal.webp";

export default function App() {
  const { user, loading } = useAuth();
  const destination = bookserRedirect(window.location, loading, user, !LOCAL_DATA && stayOnLegacy(), guestAlreadyMoved(user?.uid));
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

  if (window.location.pathname === transferPath && [bookserOrigin, "https://" + oldBookserHost].includes(window.location.origin)) {
    return LOCAL_DATA ? <LocalGuestTransferPage /> : <GuestTransferPage user={user} />;
  }
  const shelf = new URLSearchParams(window.location.search).has("profile") ? "/library" + window.location.search : "/profiles";
  return (
    <GuidePreferences>
    <ToastProvider>
      {user ? (
        <FamilyReaders key={user.uid} uid={user.uid}>
          <Switch>
            <Route path="/profiles" component={ProfileSelectPage} />
            <Route path="/library" component={LibraryPage} />
            <Route path="/read/:bookId" component={ReadingPage} />
            <Route path="/math"><Redirect to={shelf} /></Route>
            <Route path="/arena"><Redirect to={shelf} /></Route>
            <Route path="/dashboard" component={DashboardPage} />
            <Route><Redirect to="/profiles" /></Route>
          </Switch>
          <InstallPrompt />
        </FamilyReaders>
      ) : (
        <LandingPage />
      )}
    </ToastProvider>
    </GuidePreferences>
  );
}
