/**
 * The prototype's first screen: «Шырақ · Кто сейчас входит? · Я ребёнок / Я родитель». A child goes on
 * to the reader cards, a parent straight to the parent code. Shown once per app session, before the
 * profiles screen, in the campfire shell only (browser fixtures with onboarding off skip it).
 */
import "./shyrak.css";
import { useGuidePreferences } from "@/components/GuidePreferences";
import { SHYRAK_COPY } from "./copy";
import { FlameIcon } from "./ui";
import { passEntry as pass } from "./state";


export default function EntryScreen({ onChild, onParent }: { onChild: () => void; onParent: () => void }) {
  const { language } = useGuidePreferences();
  const c = SHYRAK_COPY[language] ?? SHYRAK_COPY.ru;
  return <main className="sh-entry" lang={language}>
    <span className="sh-entry-flame" aria-hidden="true"><FlameIcon /></span>
    <h1>{c.entryTitle}</h1>
    <p>{c.entryWho}</p>
    <div className="sh-entry-choices">
      <button type="button" autoFocus onClick={() => { pass(); onChild(); }}><b>{c.entryChild}</b><small>{c.entryChildHint}</small></button>
      <button type="button" onClick={() => { pass(); onParent(); }}><b>{c.entryParent}</b><small>{c.entryParentHint}</small></button>
    </div>
  </main>;
}
