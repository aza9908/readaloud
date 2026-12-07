/**
 * OwnTaleDialog — «Своя сказка»: a parent adds a tale in three steps, behind the parent gate.
 *
 *  1. Text: paste, a file (TXT / DOCX / PDF with text / EPUB) or Wikisource; title; language
 *     detected from the letters; the copyright checkbox.
 *  2. Pages: cleaned and split for the age band (talePrep.ts), band shown and changeable, pages
 *     swiped and edited inline; optional proofreading on the server, change by change.
 *  3. Cover: a painted cover from the server (up to three variants) or the drawn BookJacket.
 *
 * The tale is saved once, at the end, as the family's own book (ownerId): nobody else sees it.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, ChevronLeft, ChevronRight, FileUp, Paintbrush, RefreshCw, Search, ShieldCheck, SpellCheck, Type } from "lucide-react";
import { BookJacket } from "./BookJacket";
import { iconLabel } from "./BookserIcon";
import { CloseButton, RoomSheet } from "./RoomControls";
import { useGuidePreferences } from "./GuidePreferences";
import { useToast } from "./Toast";
import { importFile, ACCEPTED_FILE_TYPES } from "@/lib/fileImport";
import { cleanWikiText, fetchOnlineText, searchOnline, type FoundBook } from "@/lib/bookSources";
import { MAX_TOTAL_WORDS, MIN_TOTAL_WORDS, saveOwnTale } from "@/lib/firestore";
import { LocalDataError } from "@/lib/localData";
import { drawCover, ownTaleServer, proofreadTale, type OfflineReason } from "@/lib/ownTale";
import { ownTaleCopy, type OwnTaleCopy } from "@/lib/ownTaleCopy";
import { AGE_BANDS, BAND_LABEL, type AgeBand } from "@/lib/readingLevel";
import { applyChange, countWords, detectLanguage, joinPages, MAX_PAGES, paginateForBand, prepareTale, type TaleChange } from "@/lib/talePrep";
import { LANGUAGES, type Language } from "@/lib/types";
import { taleProblem } from "../../server/taleSafety.mjs";

const EMOJI_CHOICES = ["📖", "🦊", "🐻", "🚀", "🌟", "🐉", "🏰", "🌊", "🦁", "🎨"];
const COVERS_PER_BOOK = 3;

type Step = "text" | "pages" | "cover";
type Source = "text" | "file" | "wiki";
type Review = TaleChange & { state: "open" | "accepted" | "rejected" | "stale" };
type Note = { tone: "good" | "bad" | "info"; text: string } | null;

interface Props { uid: string; open: boolean; onClose: () => void; onCreated: () => void }

export function OwnTaleDialog(props: Props) {
  // A fresh sheet every time it opens: no half-finished tale left over from before.
  return props.open ? <OwnTaleSheet {...props} /> : null;
}

const newDraftId = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);

/** The changed middle of a correction, for «было → стало» without repeating the whole quote. */
function splitChange(original: string, corrected: string) {
  let start = 0;
  while (start < original.length && start < corrected.length && original[start] === corrected[start]) start++;
  let end = 0;
  while (end < original.length - start && end < corrected.length - start &&
    original[original.length - 1 - end] === corrected[corrected.length - 1 - end]) end++;
  // Widen to whole words so «пр[и]шёл» reads as «пришёл».
  while (start > 0 && /\p{L}/u.test(original[start - 1])) start--;
  while (end > 0 && /\p{L}/u.test(original[original.length - end])) end--;
  return {
    before: original.slice(0, start), after: original.slice(original.length - end),
    removed: original.slice(start, original.length - end), added: corrected.slice(start, corrected.length - end),
  };
}

function offlineNote(c: OwnTaleCopy, reason: OfflineReason | undefined, kind: "proof" | "cover"): string {
  if (reason === "unsafe") return c.unsafe;
  if (reason === "limit") return kind === "proof" ? c.proofLimit : c.coverLimit;
  return kind === "proof" ? c.proofOffline : c.coverOffline;
}

function OwnTaleSheet({ uid, onClose, onCreated }: Props) {
  const toast = useToast();
  const { language: ui } = useGuidePreferences();
  const c = ownTaleCopy[ui];
  const fileInput = useRef<HTMLInputElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [draftId] = useState(newDraftId);

  const [step, setStep] = useState<Step>("text");
  const [source, setSource] = useState<Source>("text");
  const [raw, setRaw] = useState("");
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState<Language>(ui);
  const [languageAuto, setLanguageAuto] = useState(true);
  const [rights, setRights] = useState(false);
  /** Ticked for a Wikisource text; typing another text takes the tick back. */
  const rightsFromWiki = useRef(false);
  const [note, setNote] = useState<Note>(null);
  const [reading, setReading] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FoundBook[] | null>(null);
  const [searching, setSearching] = useState(false);

  const [pages, setPages] = useState<string[]>([]);
  const [band, setBand] = useState<AgeBand>("6-7");
  const [autoBand, setAutoBand] = useState<AgeBand>("6-7");
  const [pageIndex, setPageIndex] = useState(0);

  const [proofing, setProofing] = useState(false);
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [proofNote, setProofNote] = useState<Note>(null);

  const [covers, setCovers] = useState<string[]>([]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [coverEmoji, setCoverEmoji] = useState("📖");
  const [drawing, setDrawing] = useState(false);
  const [coverNote, setCoverNote] = useState<string | null>(null);
  const coverTried = useRef(false);
  const [saving, setSaving] = useState(false);

  const top = useRef<HTMLOListElement>(null);
  // A new step starts at the top of the sheet, not where the last one was scrolled to.
  useEffect(() => { top.current?.closest(".room-sheet")?.scrollTo({ top: 0 }); }, [step]);

  const words = useMemo(() => countWords(raw), [raw]);
  const textReady = title.trim().length > 0 && words >= MIN_TOTAL_WORDS && words <= MAX_TOTAL_WORDS && rights;

  // The language follows the letters until the parent picks one.
  useEffect(() => {
    if (!languageAuto) return;
    const detected = detectLanguage(raw.slice(0, 4000));
    if (detected) setLanguage(detected);
  }, [raw, languageAuto]);

  const takeText = (text: string, suggestedTitle: string, message: Note) => {
    setRaw(text);
    setLanguageAuto(true);
    setBlocked(false);
    if (!title.trim() && suggestedTitle) setTitle(suggestedTitle.replace(/[_]+/g, " ").slice(0, 120));
    setNote(message);
    setSource("text");
  };

  async function readFile(file: File) {
    setReading(true);
    setNote({ tone: "info", text: c.fileReading });
    try {
      const result = await importFile(file);
      if (result.noTextLayer) { setNote({ tone: "bad", text: c.noTextLayer }); return; }
      if (!result.text.trim()) { setNote({ tone: "bad", text: c.fileFailed }); return; }
      takeText(result.text, result.suggestedTitle, { tone: "good", text: c.fileRead(countWords(result.text)) });
    } catch {
      setNote({ tone: "bad", text: c.fileFailed });
    } finally {
      setReading(false);
    }
  }

  async function searchWiki() {
    const topic = query.trim();
    if (!topic || searching) return;
    setSearching(true);
    setFound(null);
    setNote(null);
    try {
      const results = await searchOnline(topic, language, AbortSignal.timeout(12000));
      setFound(results);
      if (!results.length) setNote({ tone: "info", text: c.wikiNone });
    } catch {
      setNote({ tone: "bad", text: c.wikiFailed });
    } finally {
      setSearching(false);
    }
  }

  async function takeWiki(book: FoundBook) {
    setSearching(true);
    try {
      const text = cleanWikiText(await fetchOnlineText(book.title, book.language, AbortSignal.timeout(15000)));
      if (!text) { setNote({ tone: "bad", text: c.wikiNone }); return; }
      setLanguage(book.language);
      setTitle(book.title.replace(/\s*\([^)]*\)\s*$/u, "").slice(0, 120));
      takeText(text, "", { tone: "good", text: c.wikiTaken });
      setLanguageAuto(false);
      setLanguage(book.language);
      setRights(true);
      rightsFromWiki.current = true;
    } catch {
      setNote({ tone: "bad", text: c.wikiFailed });
    } finally {
      setSearching(false);
    }
  }

  function toPages() {
    if (!textReady) return;
    if (taleProblem(title + "\n" + raw)) { setBlocked(true); return; }
    const prepared = prepareTale(raw, { language });
    setPages(prepared.pages);
    setBand(prepared.band);
    setAutoBand(prepared.autoBand);
    setPageIndex(0);
    setReviews(null);
    setProofNote(null);
    setBlocked(false);
    setStep("pages");
  }

  function backToText() {
    // Page edits go back into the text, already cleaned.
    setRaw(joinPages(pages));
    setStep("text");
  }

  function changeBand(next: AgeBand) {
    setBand(next);
    setPages(current => paginateForBand(joinPages(current), next));
    setPageIndex(0);
    strip.current?.scrollTo({ left: 0 });
  }

  function editPage(index: number, text: string) {
    setPages(current => current.map((page, i) => i === index ? text : page));
  }

  function goToPage(index: number) {
    const target = Math.max(0, Math.min(pages.length - 1, index));
    const el = strip.current;
    if (el) el.scrollTo({ left: target * el.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    setPageIndex(target);
  }

  async function runProofread() {
    if (proofing) return;
    setProofing(true);
    setProofNote({ tone: "info", text: c.proofRunning });
    const result = await proofreadTale(language, pages);
    setProofing(false);
    if (result.offline) { setReviews(null); setProofNote({ tone: "info", text: offlineNote(c, result.reason, "proof") }); return; }
    setReviews(result.changes.map(change => ({ ...change, state: "open" })));
    const partial = result.checkedPages < pages.length ? " " + c.proofPartial(result.checkedPages) : "";
    setProofNote(result.changes.length ? (partial ? { tone: "info", text: partial.trim() } : null) : { tone: "good", text: c.proofNone + partial });
  }

  function decide(ids: string[], accept: boolean) {
    let next = pages;
    const states = new Map<string, Review["state"]>();
    for (const review of reviews ?? []) {
      if (!ids.includes(review.id) || review.state !== "open") continue;
      if (!accept) { states.set(review.id, "rejected"); continue; }
      const applied = applyChange(next, review);
      if (applied) next = applied;
      states.set(review.id, applied ? "accepted" : "stale");
    }
    setPages(next);
    setReviews(current => current?.map(review => states.has(review.id) ? { ...review, state: states.get(review.id)! } : review) ?? null);
  }

  async function paint() {
    if (drawing || covers.length >= COVERS_PER_BOOK) return;
    setDrawing(true);
    setCoverNote(null);
    const result = await drawCover({ language, title: title.trim(), firstPage: pages[0] ?? "", draftId, variant: covers.length });
    setDrawing(false);
    if (result.image) {
      setCovers(current => [...current, result.image!]);
      setChosen(covers.length);
    } else setCoverNote(offlineNote(c, result.reason, "cover"));
  }

  function toCover() {
    if (taleProblem(title + "\n" + pages.join("\n"))) { setBlocked(true); return; }
    setBlocked(false);
    setStep("cover");
    // One painted cover straight away: the owner asked for beautiful books by default.
    if (ownTaleServer && !coverTried.current) { coverTried.current = true; void paint(); }
  }

  async function save() {
    if (saving) return;
    const clean = pages.map(page => page.trim()).filter(Boolean);
    if (taleProblem(title + "\n" + clean.join("\n"))) { setBlocked(true); return; }
    setSaving(true);
    try {
      const { pageCount } = await saveOwnTale(uid, {
        title, language, pages: clean, band, coverEmoji, coverUrl: chosen === null ? null : covers[chosen] ?? null,
      });
      toast({ icon: "🎉", title: c.saved, description: c.savedDetail(title.trim(), pageCount) });
      onCreated();
      onClose();
    } catch (error) {
      if ((error instanceof LocalDataError && error.code === "unsafe-content") || (error instanceof Error && error.message === "unsafe-content")) setBlocked(true);
      else toast({ icon: "❌", title: c.saveFailed, description: error instanceof Error && error.message.length < 120 ? error.message : c.retry });
    } finally {
      setSaving(false);
    }
  }

  const steps: [Step, string][] = [["text", c.sourceText], ["pages", c.pagesTitle], ["cover", c.coverTitle]];
  const stepIndex = steps.findIndex(([id]) => id === step);
  const openReviews = reviews?.filter(review => review.state === "open") ?? [];
  const tooManyPages = pages.length > MAX_PAGES;
  const jacket = { language, title, coverEmoji, isCustom: true, coverUrl: chosen === null ? null : covers[chosen] ?? null };

  return (
    <RoomSheet returnFocus=".add-book" title={c.dialog} onClose={onClose} className="own-tale-sheet upload-sheet">
      <div className="sheet-toolbar">
        {step !== "text"
          ? <button type="button" className="round-control" aria-label={c.back} title={c.back} onClick={() => step === "pages" ? backToText() : setStep("pages")}>
              <ChevronLeft size={20} strokeWidth={2.4} aria-hidden="true" />
            </button>
          : <span className="tale-mark" aria-hidden="true"><BookOpen size={22} strokeWidth={2.4} /></span>}
        <div className="tale-heading">
          <p className="tale-kicker">{c.kicker}</p>
          <h2 className="font-display font-extrabold text-xl">{c.dialog}</h2>
        </div>
        <CloseButton onClick={onClose} label={c.close} />
      </div>

      <ol className="tale-steps" aria-hidden="true" ref={top}>
        {steps.map(([id, label], i) => <li key={id} data-state={i < stepIndex ? "done" : i === stepIndex ? "current" : "next"}>
          <span>{i < stepIndex ? <Check size={14} strokeWidth={3} /> : i + 1}</span>{label}
        </li>)}
      </ol>

      {blocked && <div className="tale-blocked" role="alert">
        <ShieldCheck size={24} strokeWidth={2.4} aria-hidden="true" />
        <div><p className="font-display font-extrabold">{c.unsafeTitle}</p><p>{c.unsafe}</p></div>
      </div>}

      {step === "text" && <div className="tale-step">
        <p className="tale-intro">{c.intro}</p>

        <div className="language-choices tale-sources" role="group" aria-label={c.sources}>
          {([["text", c.sourceText, Type], ["file", c.sourceFile, FileUp], ["wiki", c.sourceWiki, Search]] as const).map(([id, label, Icon]) =>
            <button key={id} type="button" aria-pressed={source === id} onClick={() => setSource(id)}>
              <Icon size={18} strokeWidth={2.4} aria-hidden="true" />{label}
            </button>)}
        </div>

        {source === "file" && <div className="tale-file">
          <button type="button" className="btn-ghost w-full" disabled={reading} onClick={() => fileInput.current?.click()}>
            <FileUp size={20} strokeWidth={2.4} aria-hidden="true" />{reading ? c.fileReading : c.fileTitle}
          </button>
          <p className="tale-hint">{c.fileHint}</p>
          <input ref={fileInput} type="file" accept={ACCEPTED_FILE_TYPES} className="hidden" aria-label={c.fileTitle}
            onChange={event => { const file = event.target.files?.[0]; if (file) void readFile(file); event.target.value = ""; }} />
        </div>}

        {source === "wiki" && <form className="tale-wiki" onSubmit={event => { event.preventDefault(); void searchWiki(); }}>
          <label className="tale-label" htmlFor="tale-wiki">{c.wikiLabel}</label>
          <div className="tale-search">
            <input id="tale-wiki" className="input" value={query} placeholder={c.wikiPlaceholder} maxLength={120} onChange={event => setQuery(event.target.value)} />
            <button type="submit" className="btn-ghost" disabled={searching || !query.trim()}><Search size={18} strokeWidth={2.4} aria-hidden="true" />{searching ? c.wikiSearching : c.wikiSearch}</button>
          </div>
          <p className="tale-hint">{c.wikiHint}</p>
          {!!found?.length && <ul className="tale-found">
            {found.map(book => <li key={book.sourceUrl}>
              <button type="button" disabled={searching} onClick={() => void takeWiki(book)}>
                <strong>{book.title}</strong>{book.snippet && <small>{book.snippet}</small>}
              </button>
            </li>)}
          </ul>}
        </form>}

        {note && <p className="tale-note" data-tone={note.tone} role={note.tone === "bad" ? "alert" : "status"}>{note.text}</p>}

        {source === "text" && <div className="tale-field">
          <label className="tale-label" htmlFor="tale-text">{c.textLabel}</label>
          <textarea id="tale-text" className="input tale-textarea" placeholder={c.textPlaceholder} value={raw}
            onChange={event => {
              setRaw(event.target.value);
              setBlocked(false);
              setNote(null);
              if (rightsFromWiki.current) { rightsFromWiki.current = false; setRights(false); }
            }} />
          <p className="tale-hint">
            {c.words(words)}
            {words > 0 && words < MIN_TOTAL_WORDS && ` · ${c.tooShort(MIN_TOTAL_WORDS)}`}
            {words > MAX_TOTAL_WORDS && ` · ${c.tooLong(MAX_TOTAL_WORDS)}`}
          </p>
        </div>}

        <div className="tale-field">
          <label className="tale-label" htmlFor="tale-title">{c.titleLabel}</label>
          <input id="tale-title" className="input" placeholder={c.titlePlaceholder} value={title} maxLength={120} onChange={event => setTitle(event.target.value)} />
        </div>

        <div className="tale-field">
          <span className="tale-label" id="tale-language">{c.languageLabel}{languageAuto && raw.trim() && <em> · {c.autoDetected}</em>}</span>
          <div className="language-choices" role="group" aria-labelledby="tale-language">
            {LANGUAGES.map(option => <button key={option.value} type="button" aria-pressed={language === option.value}
              onClick={() => { setLanguage(option.value); setLanguageAuto(false); }}>{option.label}</button>)}
          </div>
        </div>

        <label className="tale-rights">
          <input type="checkbox" checked={rights} onChange={event => { rightsFromWiki.current = false; setRights(event.target.checked); }} />
          <span className="tale-check" aria-hidden="true"><Check size={18} strokeWidth={3} /></span>
          <span>{c.rights}</span>
        </label>
        <p className="tale-privacy"><ShieldCheck size={18} strokeWidth={2.4} aria-hidden="true" />{c.privacy}</p>

        <div className="tale-actions">
          <button type="button" className="btn-primary w-full" disabled={!textReady} onClick={toPages}>
            {c.next}<ChevronRight size={20} strokeWidth={2.6} aria-hidden="true" />
          </button>
        </div>
      </div>}

      {step === "pages" && <div className="tale-step">
        <p className="tale-intro">{c.pagesIntro}</p>

        <div className="tale-band">
          <p className="tale-fits"><BookOpen size={20} strokeWidth={2.4} aria-hidden="true" />{c.fits(band)}</p>
          <div className="tale-band-choices" role="group" aria-label={c.ageLabel}>
            {AGE_BANDS.map(option => <button key={option} type="button" aria-pressed={band === option} onClick={() => changeBand(option)}>
              {BAND_LABEL[option][ui]}{option === autoBand && <small>{c.autoBand}</small>}
            </button>)}
          </div>
        </div>

        {tooManyPages && <p className="tale-note" data-tone="bad" role="alert">{c.tooManyPages(pages.length, MAX_PAGES)}</p>}

        <div className="tale-pager">
          <button type="button" className="round-control" aria-label={c.prevPage} disabled={pageIndex === 0} onClick={() => goToPage(pageIndex - 1)}>
            <ChevronLeft size={20} strokeWidth={2.4} aria-hidden="true" />
          </button>
          <p className="tale-page-count" aria-live="polite">{c.pageOf(pageIndex + 1, pages.length)}</p>
          <button type="button" className="round-control" aria-label={c.nextPage} disabled={pageIndex >= pages.length - 1} onClick={() => goToPage(pageIndex + 1)}>
            <ChevronRight size={20} strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>
        <div className="tale-pages" ref={strip} role="group" aria-label={c.pagesTitle}
          onScroll={event => { const el = event.currentTarget; setPageIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); }}>
          {pages.map((page, i) => <article key={i} className="tale-page" lang={language}>
            <span className="tale-page-number" aria-hidden="true">{i + 1}</span>
            <textarea aria-label={c.pageEdit(i + 1)} value={page} onChange={event => editPage(i, event.target.value)} />
          </article>)}
        </div>

        <section className="tale-proof" aria-labelledby="tale-proof-title">
          <div className="tale-proof-head">
            <SpellCheck size={22} strokeWidth={2.4} aria-hidden="true" />
            <div>
              <h3 id="tale-proof-title" className="font-display font-extrabold">{c.proofTitle}</h3>
              <p className="tale-hint">{c.proofIntro}</p>
            </div>
          </div>
          {reviews === null && <button type="button" className="btn-ghost w-full" disabled={proofing} onClick={() => void runProofread()}>
            <SpellCheck size={19} strokeWidth={2.4} aria-hidden="true" />{proofing ? c.proofRunning : c.proofRun}
          </button>}
          {proofNote && !proofing && <p className="tale-note" data-tone={proofNote.tone} role="status">{proofNote.text}</p>}
          {!!reviews?.length && <>
            <ul className="tale-changes">
              {reviews.map(review => {
                const part = splitChange(review.original, review.corrected);
                return <li key={review.id} data-state={review.state}>
                  <p className="tale-change-text">
                    {part.before}{part.removed && <del>{part.removed}</del>}{part.added && <ins>{part.added}</ins>}{part.after}
                  </p>
                  {review.state === "open"
                    ? <div className="tale-change-actions">
                        <button type="button" className="tale-accept" onClick={() => decide([review.id], true)}><Check size={18} strokeWidth={3} aria-hidden="true" />{c.accept}</button>
                        <button type="button" className="tale-reject" onClick={() => decide([review.id], false)}>{c.reject}</button>
                      </div>
                    : <p className="tale-change-state">{review.state === "rejected" ? c.rejected : c.accepted}</p>}
                </li>;
              })}
            </ul>
            {openReviews.length > 1 && <button type="button" className="btn-ghost w-full" onClick={() => decide(openReviews.map(review => review.id), true)}>
              <Check size={19} strokeWidth={3} aria-hidden="true" />{c.acceptAll}
            </button>}
          </>}
        </section>

        <div className="tale-actions">
          <button type="button" className="btn-primary w-full" disabled={tooManyPages || !pages.some(page => page.trim())} onClick={toCover}>
            {c.coverNext}<ChevronRight size={20} strokeWidth={2.6} aria-hidden="true" />
          </button>
        </div>
      </div>}

      {step === "cover" && <div className="tale-step">
        <p className="tale-intro">{c.coverIntro}</p>
        <div className="tale-cover-stage" data-drawing={drawing || undefined}>
          <BookJacket book={jacket} sizes="(min-width: 34rem) 30rem, 90vw" />
          {drawing && <p className="tale-cover-wait" role="status"><Paintbrush size={20} strokeWidth={2.4} aria-hidden="true" />{c.coverDrawing}</p>}
        </div>

        {covers.length > 0 && <div className="tale-cover-variants" role="group" aria-label={c.coverTitle}>
          {covers.map((src, i) => <button key={i} type="button" aria-pressed={chosen === i} aria-label={c.coverPick(i + 1)} onClick={() => setChosen(i)}>
            <img src={src} alt="" width={120} height={80} />
          </button>)}
        </div>}

        {ownTaleServer && covers.length < COVERS_PER_BOOK && !drawing && <button type="button" className="btn-ghost w-full" onClick={() => void paint()}>
          {covers.length ? <RefreshCw size={19} strokeWidth={2.4} aria-hidden="true" /> : <Paintbrush size={19} strokeWidth={2.4} aria-hidden="true" />}
          {covers.length ? c.coverMore(COVERS_PER_BOOK - covers.length) : c.coverDraw}
        </button>}
        {(coverNote || !ownTaleServer) && <p className="tale-note" data-tone="info" role="status">{coverNote ?? c.coverOffline}</p>}

        <fieldset className="tale-simple">
          <legend className="tale-label">{c.coverSimple}</legend>
          <div className="cover-swatches">
            {EMOJI_CHOICES.map(symbol => <button key={symbol} type="button" onClick={() => { setCoverEmoji(symbol); setChosen(null); }}
              aria-label={iconLabel(symbol)} title={iconLabel(symbol)} aria-pressed={chosen === null && coverEmoji === symbol}>
              <BookJacket book={{ language, title: "", coverEmoji: symbol }} sizes="54px" />
            </button>)}
          </div>
        </fieldset>

        <div className="tale-actions">
          <button type="button" className="btn-primary w-full" disabled={saving || drawing} onClick={() => void save()}>
            {saving ? c.saving : <><Check size={20} strokeWidth={2.8} aria-hidden="true" />{c.save}</>}
          </button>
        </div>
      </div>}
    </RoomSheet>
  );
}
