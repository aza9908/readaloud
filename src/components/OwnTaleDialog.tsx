/**
 * OwnTaleDialog — «Своя сказка» / «Мои книги»: a child or a parent adds a book in three steps.
 *
 *  1. Text: photos of the pages (camera or gallery, read on the server by books/ocr, each page's
 *     text editable), paste, a file (TXT / DOCX / PDF / EPUB / FB2; a scanned PDF goes the photo
 *     way) or Wikisource; title; language detected from the letters; the copyright checkbox.
 *  2. Pages: cleaned and split for the age band (talePrep.ts), band shown and changeable, pages
 *     swiped and edited inline; optional proofreading on the server, change by change.
 *  3. Cover: a painted cover from the server (up to three variants) or the drawn BookJacket.
 *
 * The tale is saved once, at the end, as the family's own book (ownerId): nobody else sees it.
 * Photos live only in this sheet's memory; the server reads and drops them. A page the reader
 * model finds frightening or adult (`mature`) needs the parent code before saving.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, BookOpen, Camera, Check, ChevronLeft, ChevronRight, FileUp, ImagePlus, Paintbrush, RefreshCw, Search, ShieldCheck, SpellCheck, Trash2, Type } from "lucide-react";
import { BookJacket } from "./BookJacket";
import { iconLabel } from "./BookserIcon";
import { CloseButton, RoomSheet } from "./RoomControls";
import { useGuidePreferences } from "./GuidePreferences";
import { useToast } from "./Toast";
import { ParentGate } from "./ParentGate";
import { ParentAction } from "./ParentAction";
import { useParentAccess } from "./ParentAccess";
import { importFile, pdfPagePictures, ACCEPTED_FILE_TYPES } from "@/lib/fileImport";
import { photoMime, PHOTO_FILE_TYPES } from "@/lib/pagePhotos";
import { cleanWikiText, fetchOnlineText, searchOnline, type FoundBook } from "@/lib/bookSources";
import { MAX_TOTAL_WORDS, MIN_TOTAL_WORDS, saveOwnTale } from "@/lib/firestore";
import { LocalDataError } from "@/lib/localData";
import { deviceBooksCopy } from "@/lib/devicePage";
import { onDeviceBooks, drawCover, MAX_PHOTO_FILE, MAX_PHOTO_PAGES, ownTaleServer as hasBookService, proofreadTale, readPagePhoto, shrinkPhoto, toWebp, type OfflineReason } from "@/lib/ownTale";
import { isIOSApp } from "@/lib/platform";
import { reviewPermits, reviewSession } from "@/lib/reviewSession";
import { myBooksCopy } from "@/lib/myBooksCopy";
import { ownTaleCopy, type OwnTaleCopy } from "@/lib/ownTaleCopy";
import { AGE_BANDS, BAND_LABEL, type AgeBand } from "@/lib/readingLevel";
import { applyChange, countWords, detectLanguage, joinPages, MAX_PAGES, paginateForBand, prepareTale, type TaleChange } from "@/lib/talePrep";
import { LANGUAGES, type Language } from "@/lib/types";
import { taleProblem } from "../../server/taleSafety.mjs";

const EMOJI_CHOICES = ["📖", "🦊", "🐻", "🚀", "🌟", "🐉", "🏰", "🌊", "🦁", "🎨"];
const COVERS_PER_BOOK = 3;

type Step = "text" | "pages" | "cover";
type Source = "photo" | "text" | "file" | "wiki";
/** One page photo: shrunk in the browser, then read on the server; the text stays editable. */
type Shot = { id: string; image: string; state: "waiting" | "reading" | "done" | "empty" | "failed" | "unsafe"; text: string; mature: boolean; language: Language | null };
/** A book file bigger than this is not a children's book (a 300-page EPUB is ~2 MB). */
const MAX_FILE_MB = 30;
type Review = TaleChange & { state: "open" | "accepted" | "rejected" | "stale" };
type Note = { tone: "good" | "bad" | "info"; text: string } | null;

/** `onCreated` gets the new book's id, so the host can open its «Как будем читать?» chooser at once. */
interface Props { uid: string; open: boolean; onClose: () => void; onCreated: (bookId: string) => void }

export function OwnTaleDialog(props: Props) {
  // No draft, picker or network operation exists before this family's PIN.
  return props.open ? <ParentAction key={props.uid} purpose="upload" onCancel={props.onClose}>
    {approved => <OwnTaleSheet {...props} approved={approved} />}
  </ParentAction> : null;
}

const importNotice = {
  ru: {
    title: "Фото и помощь Google Gemini",
    body: "С разрешения родителя Bookser передаст Google Gemini фото и сканы для распознавания, текст для проверки, название и первую страницу для обложки. Не добавляйте личные данные или лица детей.",
    allow: "Разрешаю для этой книги",
    local: "Текст и файлы с текстом можно добавить без Gemini. Сохранённая книга попадёт в библиотеку семьи.",
    search: "Поисковый запрос получит Викитека.",
  },
  kk: {
    title: "Фотосуреттер мен Google Gemini көмегі",
    body: "Ата-ананың рұқсатымен Bookser Google Gemini қызметіне мәтінді тану үшін фотосуреттер мен сканерленген беттерді, тексеру үшін мәтінді, мұқаба жасау үшін кітап атауы мен бірінші бетін жібереді. Жеке деректер мен балалардың беті көрінетін суреттерді қоспаңыз.",
    allow: "Осы кітапқа ғана рұқсат беремін",
    local: "Мәтінді немесе мәтіні бар файлды Gemini көмегінсіз қосуға болады. Кітап отбасылық кітапханада сақталады.",
    search: "Іздеу сұрауы Уикидереккөзге жіберіледі.",
  },
  en: {
    title: "Photos and help from Google Gemini",
    body: "With a parent’s permission, Bookser sends photos and scans to Google Gemini to read the pages, text for proofreading, and the title and first page for cover art. Leave out personal details and children’s faces.",
    allow: "I allow this for this book only",
    local: "You can add text and text files without Gemini. Saved books go to your family library.",
    search: "Your search goes to Wikisource.",
  },
};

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

function OwnTaleSheet({ uid, onClose, onCreated, approved }: Props & { approved: () => boolean }) {
  const toast = useToast();
  const { language: ui } = useGuidePreferences();
  const c = ownTaleCopy[ui];
  const m = myBooksCopy[ui];
  const parent = useParentAccess();
  const notice = importNotice[ui];
  // This permission belongs only to the open draft and the PIN just entered.
  // The iOS session check in localRequest remains an independent last guard.
  const [permission, setPermission] = useState<{ approved: () => boolean; session?: symbol } | null>(null);
  const ownTaleServer = hasBookService && permission?.approved === approved &&
    reviewPermits(isIOSApp, "books/ocr", permission.session);
  const scanAvailable = onDeviceBooks || ownTaleServer;
  const scanCopy = deviceBooksCopy[ui];
  const canScan = () => onDeviceBooks ? approved() && !!reviewSession() : canSend();
  const canSend = () => ownTaleServer && approved() && reviewPermits(isIOSApp, "books/ocr", permission?.session);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [ocrBusy, setOcrBusy] = useState<{ at: number; of: number } | null>(null);
  const [photoNote, setPhotoNote] = useState<Note>(null);
  const [photoCover, setPhotoCover] = useState(false);
  const [gate, setGate] = useState(false);
  const mature = shots.some(shot => shot.mature);
  const strip = useRef<HTMLDivElement>(null);
  const [draftId] = useState(newDraftId);

  const [step, setStep] = useState<Step>("text");
  const [selected, setSource] = useState<Source>("text");
  const source = selected === "photo" && !scanAvailable ? "text" : selected;
  function allowProcessing() {
    const session = reviewSession();
    if (!hasBookService || !approved() || !reviewPermits(isIOSApp, "books/ocr", session)) return;
    setPermission({ approved, session });
    if (!raw.trim()) setSource("photo");
  }
  const [raw, setRaw] = useState("");
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState<Language>(ui);
  const [languageAuto, setLanguageAuto] = useState(true);
  const [rights, setRights] = useState(false);
  /** Ticked for a Wikisource text; typing another text takes the tick back. */
  const rightsFromWiki = useRef(false);
  const [note, setNote] = useState<Note>(null);
  const [reading, setReading] = useState(false);
  const [mixedPdf, setMixedPdf] = useState<{ file: File; pages: string[] } | null>(null);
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
  const coversRef = useRef<string[]>([]);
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
    setMixedPdf(null);
    setRaw(text);
    setLanguageAuto(true);
    setBlocked(false);
    if (!title.trim() && suggestedTitle) setTitle(suggestedTitle.replace(/[_]+/g, " ").slice(0, 120));
    setNote(message);
    setSource("text");
  };

  async function readSelection(input: HTMLInputElement, photos: boolean) {
    if (!approved() || reading || ocrBusy) return;
    const files = Array.from(input.files ?? []);
    const file = files[0];
    if (!file) return;
    setMixedPdf(null);
    setReading(true);
    setNote(null);
    try {
      if (photos || (scanAvailable && await photoMime(file))) {
        setSource("photo");
        await addPhotos(files);
        return;
      }
      if (file.size > MAX_FILE_MB * 1024 * 1024) { setNote({ tone: "bad", text: m.fileTooBig(MAX_FILE_MB) }); return; }
      setNote({ tone: "info", text: c.fileReading });
      const result = await importFile(file);
      if (result.noTextLayer && scanAvailable) { await scannedPdf(file); return; }
      if (result.noTextLayer) { setNote({ tone: "bad", text: c.noTextLayer }); return; }
      if (!result.text.trim()) { setNote({ tone: "bad", text: c.fileFailed }); return; }
      const pages = result.pdfPages;
      const partial = pages && result.pageCount && result.pageCount > pages.length;
      takeText(result.text, result.suggestedTitle, partial
        ? { tone: "info", text: m.pdfPartial(pages.length, result.pageCount!) }
        : { tone: "good", text: c.fileRead(countWords(result.text)) });
      // A scanned chapter can follow a perfectly readable title page.
      // Let the reader choose whether to send only the missing pages for OCR.
      if (scanAvailable && pages?.includes("") && !partial && pages.length <= MAX_PHOTO_PAGES - shots.length) {
        setMixedPdf({ file, pages });
      }
    } catch (error) {
      const reason = (error as { name?: string })?.name;
      setNote({ tone: "bad", text: reason === "PasswordException" ? m.pdfLocked
        : reason === "InvalidPDFException" ? m.pdfBroken : c.fileFailed });
    } finally {
      // Keep the iOS picker file alive until every selected page is decoded.
      input.value = "";
      setReading(false);
    }
  }

  const newShot = (image: string): Shot => ({ id: newDraftId(), image, state: "waiting", text: "", mature: false, language: null });

  /** Camera or gallery pictures, shrunk one by one; past MAX_PHOTO_PAGES the rest is left out. */
  async function addPhotos(files: File[]) {
    setPhotoNote(null);
    const room = MAX_PHOTO_PAGES - shots.length;
    if (files.length > room) setPhotoNote({ tone: "bad", text: m.tooManyPhotos(MAX_PHOTO_PAGES) });
    const added: Shot[] = [];
    for (const file of files.slice(0, Math.max(0, room))) {
      if (!top.current) return;
      if (file.size > MAX_PHOTO_FILE) { setPhotoNote({ tone: "bad", text: m.fileTooBig(MAX_PHOTO_FILE / 1024 / 1024) }); continue; }
      try { added.push(newShot(await shrinkPhoto(file))); } catch { setPhotoNote({ tone: "bad", text: m.photoFailed }); }
    }
    if (added.length) setShots(current => [...current, ...added]);
  }

  /** A PDF of page pictures goes the photo way: its pages rendered, shrunk and read like photos. */
  async function scannedPdf(file: File, pages?: string[]) {
    const added: Shot[] = [];
    const room = MAX_PHOTO_PAGES - shots.length;
    if (room <= 0) { setNote({ tone: "bad", text: m.tooManyPhotos(MAX_PHOTO_PAGES) }); return; }
    const total = await pdfPagePictures(file, room, async (canvas, index) => {
      if (!top.current) throw new Error("closed");
      const shot = newShot(await shrinkPhoto(canvas));
      const text = pages?.[index];
      added.push(text ? { ...shot, state: "done", text } : shot);
    });
    if (!top.current) return;
    if (!added.length) { setNote({ tone: "bad", text: c.noTextLayer }); return; }
    setShots(current => [...current, ...added]);
    setSource("photo");
    setMixedPdf(null);
    setNote(null);
    setPhotoNote({ tone: total > room ? "bad" : "info", text: m.scanned(added.filter(shot => shot.state === "waiting").length) + (total > room ? " " + m.tooManyPhotos(MAX_PHOTO_PAGES) : "") });
    if (!title.trim()) setTitle(file.name.trim().replace(/\.pdf$/i, "").replace(/[_]+/g, " ").slice(0, 120));
    // Importing a scan should never submit unrelated photos still awaiting confirmation.
    void readShots(added);
  }

  function moveShot(index: number, by: number) {
    setShots(current => {
      const target = index + by;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  /** Reads the waiting pages one after another, so each page shows its own progress. */
  async function readShots(list = shots) {
    if (ocrBusy || !canScan()) return;
    const todo = list.filter(shot => shot.state === "waiting" || shot.state === "failed");
    let stop: string | null = null;
    for (let i = 0; i < todo.length && !stop && top.current; i++) {
      if (!canScan()) break;
      const shot = todo[i];
      setOcrBusy({ at: i + 1, of: todo.length });
      setShots(current => current.map(item => item.id === shot.id ? { ...item, state: "reading" } : item));
      const read = await readPagePhoto(shot.image, draftId, language);
      if (read.offline) stop = read.reason === "language" ? scanCopy.unsupported : read.reason === "limit" ? m.ocrLimit : m.ocrOffline;
      const state: Shot["state"] = read.offline ? "failed" : read.unsafe ? "unsafe" : read.hasText && read.text.trim() ? "done" : "empty";
      setShots(current => current.map(item => item.id === shot.id
        ? { ...item, state, text: state === "done" ? read.text : "", mature: read.mature, language: read.language } : item));
    }
    setOcrBusy(null);
    if (stop) setPhotoNote({ tone: "bad", text: stop });
    else setPhotoNote(previous => previous?.tone === "info" ? null : previous);
  }

  /** The read pages become the tale's text: one blank line between pages, editable on the next screen. */
  function takeShots() {
    const read = shots.filter(shot => shot.state === "done" && shot.text.trim());
    if (!read.length) { setPhotoNote({ tone: "bad", text: m.noTextAnywhere }); return; }
    takeText(read.map(shot => shot.text.trim()).join("\n\n"), "", { tone: "good", text: m.photosRead(read.length) });
    if (shots.some(shot => shot.state === "unsafe")) setBlocked(true);
  }

  async function searchWiki() {
    const topic = query.trim();
    if (!approved() || !topic || searching) return;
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
    if (!approved()) return;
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
    if (!canSend() || proofing) return;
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
    if (!canSend() || drawing || covers.length - (photoCover ? 1 : 0) >= COVERS_PER_BOOK) return;
    setDrawing(true);
    setCoverNote(null);
    const result = await drawCover({ language, title: title.trim(), firstPage: pages[0] ?? "", draftId, variant: covers.length });
    setDrawing(false);
    if (result.image) {
      coversRef.current = [...coversRef.current, result.image];
      setCovers(coversRef.current);
      setChosen(coversRef.current.length - 1);
    } else setCoverNote(offlineNote(c, result.reason, "cover"));
  }

  function toCover() {
    if (taleProblem(title + "\n" + pages.join("\n"))) { setBlocked(true); return; }
    setBlocked(false);
    setStep("cover");
    // The first page photo is a cover too: the book the child holds.
    const first = shots.find(shot => shot.state === "done");
    if (first && !photoCover) {
      setPhotoCover(true);
      void toWebp(first.image).then(image => {
        coversRef.current = [image, ...coversRef.current];
        setCovers(coversRef.current);
        setChosen(current => current === null ? (onDeviceBooks ? null : 0) : current + 1);
      }).catch(() => {});
    }
    // One painted cover straight away: the owner asked for beautiful books by default.
    if (ownTaleServer && !coverTried.current) { coverTried.current = true; void paint(); }
  }

  async function save(unlocked = false) {
    if (!approved() || saving) return;
    if (mature && !unlocked && !parent.unlocked) { setGate(true); return; }
    const clean = pages.map(page => page.trim()).filter(Boolean);
    if (taleProblem(title + "\n" + clean.join("\n"))) { setBlocked(true); return; }
    setSaving(true);
    try {
      const { id, pageCount } = await saveOwnTale(uid, {
        title, language, pages: clean, band, coverEmoji, coverUrl: chosen === null ? null : covers[chosen] ?? null,
      });
      toast({ icon: "🎉", title: c.saved, description: c.savedDetail(title.trim(), pageCount) });
      onClose();
      onCreated(id);
    } catch (error) {
      if ((error instanceof LocalDataError && error.code === "unsafe-content") || (error instanceof Error && error.message === "unsafe-content")) setBlocked(true);
      else toast({ icon: "❌", title: c.saveFailed, description: error instanceof Error && error.message.length < 120 ? error.message : c.retry });
    } finally {
      setSaving(false);
    }
  }

  // From «Сканировать книгу» the first step is about photos, not about pasting text.
  const steps: [Step, string][] = [["text", source === "photo" ? m.sourcePhoto : c.sourceText], ["pages", c.pagesTitle], ["cover", c.coverTitle]];
  const stepIndex = steps.findIndex(([id]) => id === step);
  const openReviews = reviews?.filter(review => review.state === "open") ?? [];
  const tooManyPages = pages.length > MAX_PAGES;
  const painted = covers.length - (photoCover ? 1 : 0);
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

      {mature && <div className="tale-blocked" role="status">
        <ShieldCheck size={24} strokeWidth={2.4} aria-hidden="true" />
        <div><p className="font-display font-extrabold">{m.matureTitle}</p><p>{m.mature}</p></div>
      </div>}
      {gate && <ParentGate purpose="upload" onUnlocked={() => { setGate(false); void save(true); }} onCancel={() => setGate(false)} />}

      {blocked && <div className="tale-blocked" role="alert">
        <ShieldCheck size={24} strokeWidth={2.4} aria-hidden="true" />
        <div><p className="font-display font-extrabold">{c.unsafeTitle}</p><p>{c.unsafe}</p></div>
      </div>}

      {step === "text" && <div className="tale-step">
        <p className="tale-intro">{source === "photo" ? m.photoLead : c.intro}</p>

        {hasBookService && !ownTaleServer && reviewPermits(isIOSApp, "books/ocr", reviewSession()) &&
          <details className="tale-proof" lang={ui}>
            <summary className="font-bold cursor-pointer py-3">{notice.title}</summary>
            <p className="tale-hint">{notice.body}</p>
            <p className="tale-hint">{notice.local}</p>
            <button type="button" className="btn-ghost w-full" disabled={reading || searching} onClick={allowProcessing}>
              <ShieldCheck size={20} aria-hidden="true" />{notice.allow}
            </button>
          </details>}

        {onDeviceBooks && <p className="tale-hint">{scanCopy.read}</p>}
        <div className="tale-field">
          <span className="tale-label" id="tale-language">{c.languageLabel}{languageAuto && raw.trim() && <em> · {c.autoDetected}</em>}</span>
          <div className="language-choices" role="group" aria-labelledby="tale-language">
            {LANGUAGES.map(option => <button key={option.value} disabled={reading || !!ocrBusy} type="button" aria-pressed={language === option.value}
              onClick={() => { setLanguage(option.value); setLanguageAuto(false); }}>{option.label}</button>)}
          </div>
        </div>

        <div className="language-choices tale-sources" role="group" aria-label={c.sources}>
          {([...(scanAvailable ? [["photo", m.sourcePhoto, Camera]] as const : []), ["text", c.sourceText, Type], ["file", c.sourceFile, FileUp], ["wiki", c.sourceWiki, Search]] as const).map(([id, label, Icon]) =>
            <button key={id} type="button" disabled={reading || !!ocrBusy} aria-pressed={source === id} onClick={() => setSource(id)}>
              <Icon size={18} strokeWidth={2.4} aria-hidden="true" />{label}
            </button>)}
        </div>

        {source === "photo" && <div className="tale-photos">
          <p className="tale-hint">{m.photoIntro}</p>
          <div className="tale-photo-add">
            <button type="button" className={shots.length ? "btn-ghost" : "btn-primary"} disabled={reading || !!ocrBusy || shots.length >= MAX_PHOTO_PAGES} onClick={() => cameraInput.current?.click()}>
              <Camera size={22} strokeWidth={2.4} aria-hidden="true" />{shots.length ? m.morePhotos : m.takePhoto}
            </button>
            <button type="button" className="btn-ghost" disabled={reading || !!ocrBusy || shots.length >= MAX_PHOTO_PAGES} onClick={() => galleryInput.current?.click()}>
              <ImagePlus size={22} strokeWidth={2.4} aria-hidden="true" />{m.pickPhotos}
            </button>
          </div>
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" multiple className="hidden" aria-label={m.takePhoto}
            onChange={event => void readSelection(event.currentTarget, true)} />
          <input ref={galleryInput} type="file" accept="image/*" multiple className="hidden" aria-label={m.pickPhotos}
            onChange={event => void readSelection(event.currentTarget, true)} />
          {reading && <p className="tale-note" data-tone="info" role="status">{c.fileReading}</p>}
          {photoNote && <p className="tale-note" data-tone={photoNote.tone} role={photoNote.tone === "bad" ? "alert" : "status"}>{photoNote.text}</p>}
          {shots.length > 0 && <ol className="tale-photo-list" aria-label={m.photoTitle}>
            {shots.map((shot, i) => <li key={shot.id} data-state={shot.state}>
              <div className="tale-photo-row">
                <img src={shot.image} alt={m.photoPage(i + 1)} width={56} height={72} />
                <span className="tale-photo-name">{m.photoPage(i + 1)}<small>{{ waiting: m.pageWaiting, reading: m.reading(i + 1, shots.length), done: m.pageDone,
                  empty: m.pageNoText, failed: m.pageFailed, unsafe: m.pageUnsafe }[shot.state]}</small></span>
                <span className="tale-photo-tools">
                  <button type="button" className="round-control" aria-label={m.moveUp(i + 1)} disabled={!!ocrBusy || i === 0} onClick={() => moveShot(i, -1)}><ArrowUp size={18} strokeWidth={2.6} aria-hidden="true" /></button>
                  <button type="button" className="round-control" aria-label={m.moveDown(i + 1)} disabled={!!ocrBusy || i === shots.length - 1} onClick={() => moveShot(i, 1)}><ArrowDown size={18} strokeWidth={2.6} aria-hidden="true" /></button>
                  <button type="button" className="round-control" aria-label={m.removePhoto(i + 1)} disabled={!!ocrBusy} onClick={() => setShots(current => current.filter(item => item.id !== shot.id))}><Trash2 size={18} strokeWidth={2.4} aria-hidden="true" /></button>
                </span>
              </div>
              {shot.state === "done" && <textarea className="input tale-photo-text" lang={shot.language ?? language} aria-label={m.pageText(i + 1)} value={shot.text}
                onChange={event => { const text = event.target.value; setShots(current => current.map(item => item.id === shot.id ? { ...item, text } : item)); }} />}
            </li>)}
          </ol>}
          {ocrBusy && <p className="tale-note" data-tone="info" role="status">{m.reading(ocrBusy.at, ocrBusy.of)}</p>}
          {shots.some(shot => shot.state === "waiting" || shot.state === "failed") && <button type="button" className="btn-primary w-full" disabled={reading || !!ocrBusy} onClick={() => void readShots()}>
            <SpellCheck size={20} strokeWidth={2.4} aria-hidden="true" />{m.readPhotos(shots.filter(shot => shot.state === "waiting" || shot.state === "failed").length)}
          </button>}
          {shots.some(shot => shot.state === "done") && !reading && !ocrBusy && !shots.some(shot => shot.state === "waiting") && <button type="button" className="btn-primary w-full" onClick={takeShots}>
            {m.useText}<ChevronRight size={20} strokeWidth={2.6} aria-hidden="true" />
          </button>}
        </div>}

        {source === "file" && <div className="tale-file">
          <button type="button" className="btn-ghost w-full" disabled={reading} onClick={() => fileInput.current?.click()}>
            <FileUp size={20} strokeWidth={2.4} aria-hidden="true" />{reading ? c.fileReading : c.fileTitle}
          </button>
          <p className="tale-hint">{scanAvailable ? m.fileHint : c.fileHint}</p>
          <input ref={fileInput} type="file" accept={scanAvailable ? ACCEPTED_FILE_TYPES + "," + PHOTO_FILE_TYPES : ACCEPTED_FILE_TYPES}
            className="hidden" aria-label={c.fileTitle} onChange={event => void readSelection(event.currentTarget, false)} />
        </div>}

        {source === "wiki" && <form className="tale-wiki" onSubmit={event => { event.preventDefault(); void searchWiki(); }}>
          <label className="tale-label" htmlFor="tale-wiki">{c.wikiLabel}</label>
          <div className="tale-search">
            <input id="tale-wiki" className="input" value={query} placeholder={c.wikiPlaceholder} maxLength={120} onChange={event => setQuery(event.target.value)} />
            <button type="submit" className="btn-ghost" disabled={searching || !query.trim()}><Search size={18} strokeWidth={2.4} aria-hidden="true" />{searching ? c.wikiSearching : c.wikiSearch}</button>
          </div>
          <p className="tale-hint">{c.wikiHint} {notice.search}</p>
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
          {mixedPdf && mixedPdf.pages.length <= MAX_PHOTO_PAGES - shots.length && <button type="button" className="btn-ghost w-full" disabled={reading}
            onClick={() => {
              setReading(true);
              void scannedPdf(mixedPdf.file, mixedPdf.pages)
                .catch(() => setNote({ tone: "bad", text: c.fileFailed }))
                .finally(() => setReading(false));
            }}>
            {reading ? c.fileReading : m.pdfMissing(mixedPdf.pages.filter(page => !page).length)}
          </button>}
          <label className="tale-label" htmlFor="tale-text">{c.textLabel}</label>
          <textarea id="tale-text" className="input tale-textarea" placeholder={c.textPlaceholder} value={raw} readOnly={reading}
            onChange={event => {
              setMixedPdf(null);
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

        {source !== "photo" && <>
        <div className="tale-field">
          <label className="tale-label" htmlFor="tale-title">{c.titleLabel}</label>
          <input id="tale-title" className="input" placeholder={c.titlePlaceholder} value={title} maxLength={120} onChange={event => setTitle(event.target.value)} />
        </div>

        <label className="tale-rights">
          <input type="checkbox" checked={rights} onChange={event => { rightsFromWiki.current = false; setRights(event.target.checked); }} />
          <span className="tale-check" aria-hidden="true"><Check size={18} strokeWidth={3} /></span>
          <span>{shots.some(shot => shot.state === "done") ? m.rightsPhoto : c.rights}</span>
        </label>
        <p className="tale-privacy"><ShieldCheck size={18} strokeWidth={2.4} aria-hidden="true" />{c.privacy}</p>

        <div className="tale-actions">
          <button type="button" className="btn-primary w-full" disabled={!textReady || reading} onClick={toPages}>
            {c.next}<ChevronRight size={20} strokeWidth={2.6} aria-hidden="true" />
          </button>
        </div>
        </>}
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

        {ownTaleServer && <section className="tale-proof" aria-labelledby="tale-proof-title">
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
        </section>}

        <div className="tale-actions">
          <button type="button" className="btn-primary w-full" disabled={tooManyPages || !pages.some(page => page.trim())} onClick={toCover}>
            {c.coverNext}<ChevronRight size={20} strokeWidth={2.6} aria-hidden="true" />
          </button>
        </div>
      </div>}

      {step === "cover" && <div className="tale-step">
        <p className="tale-intro">{onDeviceBooks ? scanCopy.cover : c.coverIntro}</p>
        <div className="tale-cover-stage" data-drawing={drawing || undefined}>
          <BookJacket book={jacket} sizes="(min-width: 34rem) 30rem, 90vw" />
          {drawing && <p className="tale-cover-wait" role="status"><Paintbrush size={20} strokeWidth={2.4} aria-hidden="true" />{c.coverDrawing}</p>}
        </div>

        {covers.length > 0 && <div className="tale-cover-variants" role="group" aria-label={c.coverTitle}>
          {covers.map((src, i) => <button key={i} type="button" aria-pressed={chosen === i} aria-label={photoCover && i === 0 ? m.coverPhoto : c.coverPick(i + 1 - (photoCover ? 1 : 0))} onClick={() => setChosen(i)}>
            <img src={src} alt="" width={120} height={80} />
          </button>)}
        </div>}

        {ownTaleServer && painted < COVERS_PER_BOOK && !drawing && <button type="button" className="btn-ghost w-full" onClick={() => void paint()}>
          {painted ? <RefreshCw size={19} strokeWidth={2.4} aria-hidden="true" /> : <Paintbrush size={19} strokeWidth={2.4} aria-hidden="true" />}
          {painted ? c.coverMore(COVERS_PER_BOOK - painted) : c.coverDraw}
        </button>}
        {!onDeviceBooks && (coverNote || !ownTaleServer) && <p className="tale-note" data-tone="info" role="status">{coverNote ?? c.coverOffline}</p>}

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
