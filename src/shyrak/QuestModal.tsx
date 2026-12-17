/**
 * «Задание»: today's book as three steps the app already has: read it aloud (the reader), retell
 * it (RetellDialog at the checkpoints and the end) and answer Shyraq's questions (ShyraqQuestions
 * at the end). Steps 2 and 3 open inside the reader when the book is finished, so here they show
 * as locked until then. «Find pairs» and «draw» from the prototype are phase 2.
 */
import { BookJacket } from "@/components/BookJacket";
import { useGuidePreferences } from "@/components/GuidePreferences";
import type { PathNode } from "@/lib/childHome";
import type { Book, ReadingSession } from "@/lib/types";
import { SHYRAK_COPY } from "./copy";
import { CloseX, Coin, GoldButton, Panel } from "./ui";

function StepArt({ n }: { n: number }) {
  const paths = [
    <><path d="M10 18c10-5 18-4 26 2v30c-8-5-16-6-26-2z" fill="#f6ecd5" stroke="#8a6a3a" strokeWidth="2" /><path d="M62 18c-10-5-18-4-26 2v30c8-5 16-6 26-2z" fill="#ead9b4" stroke="#8a6a3a" strokeWidth="2" /><path d="M36 16l3 6 6 1-5 4 2 6-6-3-6 3 2-6-5-4 6-1z" fill="#ffcf5a" /></>,
    <><path d="M12 16h40a8 8 0 0 1 8 8v16a8 8 0 0 1-8 8H30l-12 10 2-10h-8a8 8 0 0 1-8-8V24a8 8 0 0 1 8-8z" fill="#cfc4b3" stroke="#6b5a45" strokeWidth="2" /><path d="M16 28h32M16 36h22" stroke="#6b5a45" strokeWidth="2.4" strokeLinecap="round" /></>,
    <><circle cx="36" cy="34" r="22" fill="#cfc4b3" stroke="#6b5a45" strokeWidth="2" /><path d="M29 28a7 7 0 1 1 10 6c-2 1-3 2-3 5" fill="none" stroke="#6b5a45" strokeWidth="3" strokeLinecap="round" /><circle cx="36" cy="46" r="2.2" fill="#6b5a45" /></>,
  ];
  return <svg width="72" height="64" viewBox="0 0 72 64" aria-hidden="true">{paths[n]}</svg>;
}

function Padlock() {
  return <svg className="sh-lock" width="26" height="30" viewBox="0 0 26 30" aria-hidden="true">
    <path d="M7 13V9a6 6 0 0 1 12 0v4" fill="none" stroke="#c98b5a" strokeWidth="3" />
    <rect x="3" y="12" width="20" height="16" rx="4" fill="#b8703f" stroke="#6e3c1c" strokeWidth="1.5" /><circle cx="13" cy="19" r="2.4" fill="#4a2410" />
  </svg>;
}

export default function QuestModal({ open, onClose, node, book, session, onStart }: {
  open: boolean; onClose: () => void; node: PathNode; book?: Book; session?: ReadingSession; onStart: () => void;
}) {
  const { language } = useGuidePreferences();
  const c = SHYRAK_COPY[language] ?? SHYRAK_COPY.ru;
  const finished = node.percent >= 100;
  // Steps 2 and 3 run inside the reader at the end of the book; they never start from here.
  const states = [finished ? "done" : "active", "locked", "locked"] as const;
  return <Panel open={open} onClose={onClose} labelledBy="sh-quest-title" className="sh-quest">
    <div className="sh-quest-head">
      {book && <span className="sh-quest-art" aria-hidden="true"><BookJacket book={book} sizes="60vw" /></span>}
      <CloseX label={c.close} onClick={onClose} />
      <span className="sh-tag">{c.questTag}</span>
      <h2 id="sh-quest-title" lang={book?.language}>{node.title}</h2>
      <p>{c.questLead}</p>
    </div>
    <div className="sh-quest-reward">
      <Coin size={44} />
      <div>
        <small>{c.questReward}</small>
        <strong>{c.questRewardText}</strong>
        <span className="sh-segments" aria-hidden="true">{states.map((s, i) => <i key={i} data-done={s === "done" || undefined} />)}</span>
      </div>
    </div>
    <ol className="sh-steps">
      {c.steps.map((title, i) => <li key={i} className="sh-step" data-state={states[i]}>
        <span className="sh-step-n" aria-hidden="true">{i + 1}</span>
        <span className="sh-step-art"><StepArt n={i} />{states[i] === "locked" && <Padlock />}</span>
        <strong>{title}</strong>
        <span className="sh-card-sub">{i === 0 ? (finished ? c.stepDone : c.stepPages(book?.pages.length ?? 0)) : c.stepLocked}</span>
        {i === 0 && !finished && <GoldButton onClick={onStart}>{session ? c.continue : c.start}</GoldButton>}
      </li>)}
    </ol>
    <p className="sh-muted sh-later">{c.later}</p>
  </Panel>;
}
