/**
 * The prototype's first screen: «Шырақ · Кто сейчас входит? · Я ребёнок / Я родитель». A child goes on
 * to the reader cards, a parent straight to the parent code. Shown once per app session, before the
 * profiles screen, in the campfire shell only (browser fixtures with onboarding off skip it).
 */
import "./shyrak.css";
import type { ReactNode } from "react";
import { isIOSApp } from "@/lib/platform";
import { useGuidePreferences } from "@/components/GuidePreferences";
import { SHYRAK_COPY } from "./copy";
import { passEntry as pass } from "./state";


export default function EntryScreen({ onChild, onParent, children }: { onChild: () => void; onParent: () => void; children?: ReactNode }) {
  const { language } = useGuidePreferences();
  const c = SHYRAK_COPY[language] ?? SHYRAK_COPY.ru;
  const parentHint = isIOSApp && !children
    ? { ru: "Вход через Apple и отчёты", kk: "Apple арқылы кіру және есептер", en: "Sign in with Apple and view reports" }[language]
    : c.entryParentHint;
  return <main className="sh-entry" lang={language}>
    <span className="sh-entry-flame" aria-hidden="true">🔥</span>
    <h1>{c.entryTitle}</h1>
    <p>{c.entryWho}</p>
    <div className="sh-entry-choices">
      <button type="button" onClick={() => { pass(); onChild(); }}><b>{c.entryChild}</b><small>{c.entryChildHint}</small></button>
      <button type="button" onClick={() => { pass(); onParent(); }}><b>{c.entryParent}</b><small>{parentHint}</small></button>
    </div>
    {children}
  </main>;
}
