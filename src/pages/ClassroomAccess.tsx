import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Redirect, Route, useLocation, useSearch } from "wouter";
import { useParentAccess } from "@/components/ParentAccess";
import { ParentGate } from "@/components/ParentGate";
import { useFamilyReaders } from "@/components/FamilyReaders";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { ReaderWelcome } from "./ProfileSelectPage";
import { currentSeat } from "@/components/classroom/model";
import { CLASS_ENTRY } from "@/lib/classEntry";
import { useClassroom, type Student, type StudentAction } from "@/lib/classroom";
import type { ChildProfile } from "@/lib/types";
import { libraryShelf } from "@/lib/licensedLibrary";
import ReadingPage from "./ReadingPage";
import ClassroomPage from "./ClassroomPage";
import FreeShelf from "./FreeShelf";

const EducationPlans = lazy(() => import("./EducationPlans"));
const BookModePage = lazy(() => import("./BookModePage"));

export default function ClassroomAccess({ anonymous }: { anonymous: boolean }) {
  const [path, navigate] = useLocation();
  const profileId = new URLSearchParams(useSearch()).get("profile");
  const { profiles } = useFamilyReaders();
  const parent = useParentAccess();
  const [plans, setPlans] = useState(false);
  const back = useCallback(() => setPlans(false), []);
  useEffect(() => { if (!parent.unlocked) setPlans(false); }, [parent.unlocked]);
  // The newly created guest profile can arrive one polling interval later.
  const [wait, setWait] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setWait(false), 6000);
    return () => window.clearTimeout(timer);
  }, []);
  if (!anonymous) {
    if (profileId || path !== "/classroom") return <Redirect to="/profiles" replace />;
    if (!parent.unlocked) return <ParentGate purpose="dashboard" onCancel={() => navigate("/profiles")} />;
    return plans ? <Suspense fallback={<ReaderWelcome />}><EducationPlans back={back} /></Suspense>
      : <ClassroomPage onPlans={() => setPlans(true)} />;
  }
  if (!profileId) return <Redirect to="/profiles?class=1" replace />;
  const profile = profiles?.find(reader => reader.id === profileId);
  if (!profile) return wait ? <ReaderWelcome /> : <Redirect to="/profiles?class=1" replace />;
  if (path === "/classroom") return <ClassroomPage profileId={profile.id} onPlans={back} />;
  return <SchoolBooks profile={profile} path={path} />;
}

const statusQuery = { action: "student" } as const;
function SchoolBooks({ profile, path }: { profile: ChildProfile; path: string }) {
  const { data, offline, problem, now } = useClassroom<Student, StudentAction>(statusQuery, profile.id);
  const [, navigate] = useLocation();
  const { language } = useGuidePreferences();
  const c = CLASS_ENTRY[language];
  const room = "/classroom?profile=" + encodeURIComponent(profile.id);
  if (!data && !offline && !problem) return <ReaderWelcome />;
  // A short network handoff must not unmount a live reading session. An
  // explicit revocation, expiry or stale authorization closes the book.
  if (data?.status !== "approved" || !currentSeat(data, now)) {
    return <main className="world-shell py-10 space-y-4">
      <p role="alert">{c.closed}</p>
      <button className="world-primary" onClick={() => navigate(room, { replace: true })}>{c.room}</button>
    </main>;
  }
  if (path === "/class-library") return <FreeShelf school profile={profile} profileId={profile.id} />;
  const [, , id, mode] = path.split("/");
  if (!libraryShelf.some(book => book.id === id)) return <Redirect to={room} replace />;
  if (!mode) return <ReadingPage freeReading school />;
  return <Suspense fallback={<ReaderWelcome />}>
    <Route path="/read/:bookId/self"><BookModePage knownProfile={profile} school /></Route>
  </Suspense>;
}
