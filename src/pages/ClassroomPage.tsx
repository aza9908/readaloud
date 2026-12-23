import { useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft } from "lucide-react";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { copy } from "@/components/classroom/copy";
import TeacherPanel from "@/components/classroom/TeacherPanel";
import StudentPanel from "@/components/classroom/StudentPanel";
import "./Classroom.css";

export default function ClassroomPage({profileId, onPlans}: { profileId?:string; onPlans:()=>void }) {
  const { language } = useGuidePreferences();
  const [, navigate] = useLocation();
  const c = copy[language];
  const [reading, setReading] = useState(false);
  return <main className="classroom" lang={language}>
    <div className="cr-stack cr-wrap">
      <header>
        <button className="cr-icon" aria-label={c.back} onClick={() => {
          if (!reading || window.confirm(c.quit)) navigate("/profiles", {replace:true});
        }}><ArrowLeft/></button>
        <h1>{profileId === undefined ? c.teacher : c.arena}</h1>
      </header>
      {profileId === undefined ? <TeacherPanel language={language} onPlans={onPlans}/> :
        <StudentPanel key={profileId} profileId={profileId} language={language} setReading={setReading}/>}
    </div>
  </main>;
}
