/**
 * BookModePage — two calm ways to read a book besides reading aloud with the cursor (owner,
 * 2026-12-17): «Слушаю Bookser» (Shyraq's voice reads page by page, the word being said lit) and
 * «Читаю сам» (text only, no microphone, the child's own pace). Both end with Bookser's questions.
 *
 * Nothing here touches the reading engine. The narration is the reader's own «Послушать страницу»
 * path (narrationChunks + the guide voice and its cache), synthesised only for the page that is
 * open and only for the first LISTEN_WORDS words of a book. The questions are ShyraqQuestions with
 * typed or picked answers. The result goes through completeSession, the one completion path: with
 * no words read aloud it records the quiz and pays nothing (coins are for reading aloud).
 */
import { shyrakShell } from "@/lib/shell";
import { useIsWideScreen } from "@/hooks/useIsWideScreen";
import { SHYRAK_ASSETS } from "@/shyrak/assets";
import "@/shyrak/mode.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { ChevronLeft, ChevronRight, Minus, Pause, Play, Plus } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useGuideVoice, type GuideAudio } from "@/hooks/useGuideVoice";
import { useGuidePreferences } from "@/components/GuidePreferences";
import { KaraokeText } from "@/components/KaraokeText";
import { GlossaryBubble } from "@/components/GlossaryBubble";
import { useWordMeaning } from "@/hooks/useWordMeaning";
import { ShyraqQuestions } from "@/components/ShyraqQuestions";
import { ChildSkeleton } from "@/components/ChildShell";
import { LOAD_COPY } from "@/lib/readerCopy";
import { completeSession, getBook, getProfile, openReadingSession } from "@/lib/firestore";
import { narrationChunks, SPEECH_SERVICE_ENABLED } from "@/lib/speechService";
import { bookStressTable, narrationText } from "@/lib/narrationStress";
import { bookStressFor, glossarySpeech } from "@/lib/glossary";
import { bandForBook } from "@/lib/readingLevel";
import { readerTypeSize, saveReaderTypeSize, TYPE_MAX, TYPE_MIN } from "@/lib/readerSettings";
import { pageIllustrations } from "@/lib/pageIllustrations";
import { agePicture, readerIllustrationBand } from "@/lib/ageIllustrations";
import { myBooksCopy } from "@/lib/myBooksCopy";
import type { Book, ChildProfile, QuizScore } from "@/lib/types";
import { SCENE_SIZES, useLibraryHd } from "@/lib/libraryHd";

/** Shyraq reads at most this many words of one book aloud (ElevenLabs cost); the rest is read alone. */
export const LISTEN_WORDS = 2500;

export type BookMode = "listen" | "self";
export const isBookMode = (value: string | undefined): value is BookMode => value === "listen" || value === "self";

function store(): Storage | undefined {
  try { return localStorage; } catch { return undefined; }
}

/** The page picture of the mode scene: srcset on the web, the 1600 px version swapped in by the app. */
function ScenePicture({ sources }: { sources: (string | null | undefined)[] }) {
  const [failed, setFailed] = useState<string[]>([]);
  const url = sources.find((src): src is string => !!src && !failed.includes(src));
  const image = useLibraryHd(url, src => setFailed(previous => [...previous, src]));
  return url ? <img key={image.srcSet ?? url} sizes={SCENE_SIZES} alt="" decoding="async" {...image} /> : null;
}

export default function BookModePage({ knownProfile, school = false }: { knownProfile?: ChildProfile; school?: boolean }) {
  const wide = useIsWideScreen();
  const { user } = useAuth();
  const params = useParams<{ bookId: string; mode: string }>();
  const mode: BookMode = params.mode === "listen" ? "listen" : "self";
  const profileId = new URLSearchParams(useSearch()).get("profile") ?? "";
  const [, navigate] = useLocation();
  const [book, setBook] = useState<Book | null | undefined>(undefined);
  const [profile, setProfile] = useState<ChildProfile | null>(null);
  const [loadError, setLoadError] = useState<"missing" | "network" | null>(null);
  const [retry, setRetry] = useState(0);
  const [pageIndex, setPageIndex] = useState(0);
  const [step, setStep] = useState<"read" | "questions" | "done">("read");
  const [score, setScore] = useState<QuizScore | null>(null);
  const [voiceFailed, setVoiceFailed] = useState(false);
  const voice = useGuideVoice();
  const { activate, speak, stop, playing, subscribeVoiceLevel } = voice;
  const guide = useGuidePreferences();

  useEffect(() => {
    if (!user) return;
    setLoadError(null);
    let live = true;
    const timeout = window.setTimeout(() => {
      live = false;
      setLoadError("network");
    }, 15000);
    // On the free shelf both the story and the selected reader are already
    // available. A lost cellular connection need not block silent reading.
    void Promise.all([getBook(params.bookId),
      knownProfile?.id === profileId ? knownProfile : getProfile(user.uid, profileId),
    ]).then(([story, reader]) => {
      if (!live) return;
      if (!story || !reader) { setLoadError("missing"); return; }
      setBook(story);
      setProfile(reader);
    }).catch(() => { if (live) setLoadError("network"); })
      .finally(() => window.clearTimeout(timeout));
    return () => { live = false; window.clearTimeout(timeout); };
  }, [user, params.bookId, profileId, knownProfile, retry]);

  const language = book?.language ?? guide.language;
  const m = myBooksCopy[language];
  const band = book ? bandForBook(book) : "8-9";
  const [fontSize, setFontSize] = useState(() => readerTypeSize(store(), profileId, "8-9"));
  useEffect(() => { if (book) setFontSize(readerTypeSize(store(), profileId, bandForBook(book))); }, [book, profileId]);
  const resize = (by: number) => setFontSize(size => saveReaderTypeSize(store(), profileId, band, Math.max(TYPE_MIN, Math.min(TYPE_MAX, size + by))));

  const pageText = book?.pages[pageIndex] ?? "";
  const { words, paragraphSizes } = useMemo(() => {
    const paras = pageText.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    const perPara = paras.map(p => p.split(/\s+/).filter(Boolean));
    return { words: perPara.flat(), paragraphSizes: perPara.map(w => w.length) };
  }, [pageText]);
  const { gloss, glossKeys, openGloss, closeGloss } = useWordMeaning(book, pageIndex, words);
  const wordsBefore = useMemo(() => (book?.pages ?? []).slice(0, pageIndex).reduce((sum, page) => sum + page.split(/\s+/).filter(Boolean).length, 0), [book, pageIndex]);
  const canVoice = mode === "listen" && SPEECH_SERVICE_ENABLED && wordsBefore < LISTEN_WORDS;
  const stress = useMemo(() => bookStressTable(book ? bookStressFor(book) : undefined), [book]);
  const illustrations = useMemo(() => book ? pageIllustrations(book) : [], [book]);
  const registerWordEl = useCallback(() => {}, []);

  // The word being said, toggled on the DOM: the text never re-renders while Shyraq reads.
  const lit = useRef<HTMLElement | null>(null);
  const showWord = useCallback((index: number | null) => {
    lit.current?.classList.remove("word-narrated");
    const el = index === null ? null : document.querySelector<HTMLElement>(`.mode-text [data-word-index="${index}"]`);
    el?.classList.add("word-narrated");
    lit.current = el;
  }, []);
  /** While true, the next page starts by itself after this one is read. */
  const listening = useRef(false);
  const explainWord = useCallback((index: number, anchor: HTMLElement) => {
    listening.current = false;
    stop();
    showWord(null);
    openGloss(index, anchor);
  }, [openGloss, showWord, stop]);

  const readPage = useCallback(async (index: number) => {
    if (!book) return;
    const text = book.pages[index] ?? "";
    let offset = 0;
    const parts: GuideAudio[] = narrationChunks(text).map(chunk => {
      const first = offset;
      offset += chunk.split(/\s+/).filter(Boolean).length;
      return { language: book.language, text: narrationText(chunk, book.language, stress), patient: true, follow: (word: number) => showWord(first + word) };
    });
    const result = await speak(parts);
    showWord(null);
    if (result === "unavailable") { listening.current = false; setVoiceFailed(true); return; }
    if (result !== "played" || !listening.current) return;
    if (index + 1 < book.pages.length) setPageIndex(index + 1);
    else { listening.current = false; setStep("questions"); }
  }, [book, speak, showWord, stress]);

  // A new page while listening is read as soon as it is shown.
  useEffect(() => {
    if (listening.current && canVoice && step === "read") void readPage(pageIndex);
    else if (listening.current && !canVoice) listening.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageIndex]);
  useEffect(() => () => { listening.current = false; stop(); }, [stop]);

  function toggle() {
    closeGloss();
    if (playing || listening.current) { listening.current = false; stop(); showWord(null); return; }
    activate();
    setVoiceFailed(false);
    listening.current = true;
    void readPage(pageIndex);
  }

  function turn(to: number) {
    if (!book) return;
    closeGloss();
    if (to >= book.pages.length) { listening.current = false; stop(); setStep("questions"); return; }
    if (!listening.current) stop();
    setPageIndex(Math.max(0, to));
    window.scrollTo({ top: 0, behavior: "instant" });
    document.querySelector(".mode-page")?.scrollTo({ top: 0 });
  }

  async function finish(result?: QuizScore) {
    setScore(result ?? null);
    setStep("done");
    if (!user || !book || !profile) return;
    // The one completion path: no words were read aloud, so it keeps the quiz and pays nothing.
    try {
      const session = await openReadingSession(user.uid, profileId, book);
      await completeSession(user.uid, profileId, session.id, book.language, 0, {
        bookId: book.id, wordsRead: 0, band: bandForBook(book), childAge: profile.age, quiz: result,
      });
    } catch { /* the questions were answered; a lost record is not worth an error */ }
  }

  if (loadError) {
    const copy = LOAD_COPY[guide.language];
    return <main className="world-shell max-w-xl py-10 space-y-4">
      <p role="alert">{copy[loadError]}</p>
      <button className="world-primary" onClick={() => setRetry(n => n + 1)}>{copy.retry}</button>
      <button className="world-secondary" onClick={() => navigate("/profiles")}>{copy.readers}</button>
    </main>;
  }
  if (!user || !book || !profile) return <ChildSkeleton cards={1} />;
  const shelf = (school ? "/class-library" : "/library") + "?profile=" + encodeURIComponent(profileId);
  const last = pageIndex + 1 >= book.pages.length;

  // Campfire shell: the page's picture full-bleed like the reader; own books fall back to their
  // photo or cover, then to the forest scene.
  const pic = illustrations[pageIndex];
  const wideScene = shyrakShell && wide;
  const art = pic && pic.art.kind !== "initial" ? pic.art : null;
  const scenePictures = [pic?.originals[0], art && agePicture(art, readerIllustrationBand(profile.age)),
    art?.page, art?.cover, book.coverUrl, SHYRAK_ASSETS.forest.poster];

  return (
    <main className={"world-shell child-shell mode-shell" + (shyrakShell ? " sh-mode-shell" : "")} lang={language} data-mode={mode}>
      {shyrakShell && <div className="sh-mode-scene" aria-hidden="true"><ScenePicture key={pageIndex} sources={scenePictures} /></div>}
      <header className="mode-top">
        <button type="button" className="round-control" aria-label={m.back} onClick={() => { stop(); navigate(shelf); }}>
          <ChevronLeft size={22} strokeWidth={2.6} aria-hidden="true" />
        </button>
        <div className="mode-title">
          <p className="mode-kicker">{mode === "listen" ? m.modeListen : m.modeSelf}</p>
          <h1 className="font-display font-extrabold">{book.title}</h1>
        </div>
        <div className="mode-size" role="group">
          <button type="button" className="round-control" aria-label={m.smaller} disabled={fontSize <= TYPE_MIN} onClick={() => resize(-2)}><Minus size={20} strokeWidth={2.6} aria-hidden="true" /></button>
          <button type="button" className="round-control" aria-label={m.bigger} disabled={fontSize >= TYPE_MAX} onClick={() => resize(2)}><Plus size={20} strokeWidth={2.6} aria-hidden="true" /></button>
        </div>
      </header>

      {step !== "done" && <>
        <article className="mode-page kid-card" aria-label={m.pageOf(pageIndex + 1, book.pages.length)}>
          <div className="reading-canvas mode-text" lang={book.language}>
            <KaraokeText key={pageIndex} words={words} paragraphSizes={paragraphSizes} registerWordEl={registerWordEl} fontSizePx={wideScene ? Math.round(fontSize * 1.5) : fontSize}
              language={book.language} guideLanguage={language} spokenIndex={null} glossary={glossKeys}
              onGloss={step === "read" ? explainWord : undefined} />
            {gloss && step === "read" && <GlossaryBubble target={gloss} language={book.language} playing={playing} close={closeGloss}
              retry={() => openGloss(gloss.index, gloss.anchor)}
              listen={SPEECH_SERVICE_ENABLED && (mode === "self" || canVoice) ? entry => {
                activate();
                void speak([{ language: book.language, text: narrationText(glossarySpeech(gloss.word, entry, book.language), book.language, stress) }]);
              } : undefined} />}
          </div>
        </article>

        {mode === "listen" && (!SPEECH_SERVICE_ENABLED || voiceFailed) && <p className="tale-note" data-tone="info" role="status">{m.voiceUnavailable}</p>}
        {mode === "listen" && SPEECH_SERVICE_ENABLED && wordsBefore >= LISTEN_WORDS && <p className="tale-note" data-tone="info" role="status">{m.listenCap(LISTEN_WORDS)}</p>}

        <nav className="mode-controls" aria-label={m.pageOf(pageIndex + 1, book.pages.length)}>
          <button type="button" className="btn-ghost mode-prev" disabled={pageIndex === 0} onClick={() => turn(pageIndex - 1)}>
            <ChevronLeft size={20} strokeWidth={2.6} aria-hidden="true" /><span className="mode-turn-label">{m.prev}</span>
          </button>
          <span className="mode-center">
            {mode === "listen" && <button type="button" className="btn-primary mode-play" disabled={!canVoice} aria-pressed={playing}
              onClick={toggle}>{playing ? <Pause size={22} aria-hidden="true" /> : <Play size={22} aria-hidden="true" />}{playing ? m.pause : m.play}</button>}
            <output className="mode-count">{m.pageOf(pageIndex + 1, book.pages.length)}</output>
          </span>
          <button type="button" className={(last ? "btn-primary" : "btn-ghost") + " mode-next"} onClick={() => turn(pageIndex + 1)}>
            <span className="mode-turn-label">{last ? m.finish : m.next}</span><ChevronRight size={20} strokeWidth={2.6} aria-hidden="true" />
          </button>
        </nav>
      </>}

      {step === "questions" && <ShyraqQuestions book={book} illustrations={illustrations} language={book.language} guideLanguage={language}
        title={book.title} age={profile.age ?? 7} text={book.pages.join("\n\n")} device={null} engine="browser" typeOnly
        speak={mode === "listen" && SPEECH_SERVICE_ENABLED && guide.spoken} playing={playing} subscribeVoiceLevel={subscribeVoiceLevel}
        play={(parts, options) => speak(parts, options)} stopAudio={stop} onFinished={result => void finish(result)} />}

      {step === "done" && <section className="mode-done kid-card" aria-labelledby="mode-done-title">
        <h2 id="mode-done-title" className="font-display font-extrabold">{m.doneTitle}</h2>
        {score && score.total > 0 && <p className="mode-score">{m.doneScore(score.correct, score.total)}</p>}
        <p>{m.coinsAloud}</p>
        <button type="button" className="btn-primary w-full" onClick={() => navigate(`/read/${book.id}?profile=${encodeURIComponent(profileId)}` + (school ? "&class=1" : ""))}>{m.readAloudNow}</button>
        <button type="button" className="btn-ghost w-full" onClick={() => navigate(shelf)}>{m.back}</button>
      </section>}
    </main>
  );
}
