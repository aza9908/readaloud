import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, BookOpen } from "lucide-react";
import { getBooks } from "@/lib/firestore";
import { beginMission, pickFirstBook, writeFirstRun } from "@/lib/firstRun";
import { FIRST_RUN } from "@/lib/shyraqLines";
import type { Book, ChildProfile } from "@/lib/types";
import { useSpokenLine, type GuideVoice } from "@/hooks/useSpokenLine";
import { ShyraqAvatar } from "./ShyraqAvatar";
import { SpokenCaption } from "./SpokenCaption";

export type FirstRunReader = Pick<ChildProfile, "id" | "name" | "age" | "defaultLanguage">;

/** Without voice each line stays up long enough to read it, then Shyraq moves on himself. */
const readingTime = (text: string) => Math.min(7000, Math.max(2600, text.split(/\s+/u).length * 420));
const pause = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(timer); resolve(); }, { once: true });
});

/**
 * A new reader's first minute: Shyraq says who he is, what tiyn are for, and then opens the
 * first book himself (by age and language), straight into reading with Mission 1. One tap on
 * "Skip" goes to the shelf instead; the mission is still waiting on the first card there.
 */
export function FirstRunIntro({ uid, reader, voice, voiced, onDone }: {
  uid: string;
  reader: FirstRunReader;
  voice: GuideVoice;
  /** The parent's "voice hints" setting: off means Shyraq's words show without sound. */
  voiced: boolean;
  onDone: (path: string) => void;
}) {
  const { language } = useGuidePreferences();
  const copy = FIRST_RUN[language];
  const { caption, line, say, clear } = useSpokenLine(voice);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const book = useRef<Promise<Book | null>>();
  const skipStep = useRef<AbortController>();
  const finished = useRef(false);

  book.current ??= getBooks(uid, language)
    .then(books => pickFirstBook(books, reader.age, language))
    .catch(() => null);

  async function finish(open: boolean) {
    if (finished.current) return;
    finished.current = true;
    skipStep.current?.abort();
    const chosen = await book.current;
    writeFirstRun(localStorage, reader.id, beginMission(chosen?.id));
    clear();
    onDone(open && chosen ? `/read/${chosen.id}?profile=${reader.id}` : `/library?profile=${reader.id}`);
  }

  useEffect(() => {
    const cancel = new AbortController();
    void (async () => {
      for (const [index, text] of [[0, copy.hello], [1, copy.tiyn]] as const) {
        if (cancel.signal.aborted) return;
        setStep(index);
        const local = skipStep.current = new AbortController();
        cancel.signal.addEventListener("abort", () => local.abort(), { once: true });
        const outcome = await Promise.race([
          say(text, language, voiced),
          new Promise<"stopped">(resolve => local.signal.addEventListener("abort", () => resolve("stopped"), { once: true })),
        ]);
        if (cancel.signal.aborted || finished.current) return;
        if (outcome === "unavailable") await pause(readingTime(text), local.signal);
        else if (outcome === "played") await pause(450, local.signal);
      }
      if (cancel.signal.aborted || finished.current) return;
      setStep(2);
      void say(copy.opening, language, false);
      await pause(900, cancel.signal);
      if (!cancel.signal.aborted) await finish(true);
    })();
    return () => { cancel.abort(); voice.stop(); };
    // One run per mount: the reader does not change while the intro is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** "Next" cuts the current line short and moves on at once. */
  function next() {
    voice.stop();
    if (step >= 1) { void finish(true); return; }
    skipStep.current?.abort();
  }

  return <Dialog.Root open onOpenChange={open => { if (!open) void finish(false); }}>
    <Dialog.Portal>
      <Dialog.Content className="first-run" aria-describedby={undefined} lang={language}
        onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}>
        <Dialog.Title className="sr-only">{copy.title}</Dialog.Title>
        <div className="first-run-bar">
          <ol className="first-run-steps" aria-hidden="true">{[0, 1, 2].map(i => <li key={i} data-on={i <= step ? "" : undefined} />)}</ol>
          <button type="button" className="bar-link first-run-skip" onClick={() => void finish(false)}>{copy.skip}</button>
        </div>
        <div className="guide-landing first-run-body">
          <div className="guide-landing-art" aria-hidden="true">
            <ShyraqAvatar subscribeVoiceLevel={voice.subscribeVoiceLevel} playing={voice.playing}
              mood={step === 0 ? "hello" : step === 1 ? "encourage" : "celebrate"} />
          </div>
          <section className="guide-landing-copy">
            <div className="guide-bubble first-run-bubble" data-speaking={voice.playing ? "true" : undefined}>
              <h2 className="first-run-name">{reader.name}</h2>
              {line && <SpokenCaption ref={caption} line={line} />}
            </div>
            <button type="button" className="world-primary first-run-next" onClick={next} disabled={step === 2}>
              {step === 0 ? <>{copy.next}<ArrowRight size={22} strokeWidth={2.6} aria-hidden="true" /></>
                : <><BookOpen size={22} strokeWidth={2.6} aria-hidden="true" />{copy.open}</>}
            </button>
          </section>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
