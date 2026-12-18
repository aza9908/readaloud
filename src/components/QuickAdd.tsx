/**
 * QuickAdd — «добавить и слушать», the app's main way in (owner, 2026-12-17): a page photo, a pasted
 * text or a file, one tap on «Слушать», and Bookser is reading the new book aloud.
 *
 * The title and the language come from the text, the cover from the first photo. Proofreading,
 * pages by age and painted covers stay in the full sheet (OwnTaleDialog), one link away. The safety
 * rules are the same as there: taleSafety refuses a text, and a page the model finds frightening or
 * adult needs the parent code. Photos live only in this sheet's memory.
 *
 * Mounted by the tab bar, so it is on every child screen; home's three buttons call it by ref. The
 * file inputs are always mounted: a picker opens only inside the tap itself.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Camera, ClipboardPaste, FileUp, Headphones, ImagePlus, Plus, ShieldCheck, SpellCheck, Trash2, Type } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { CloseButton, RoomSheet } from "./RoomControls";
import { useGuidePreferences } from "./GuidePreferences";
import { useParentAccess } from "./ParentAccess";
import { ParentGate } from "./ParentGate";
import { OwnTaleDialog } from "./OwnTaleDialog";
import { useToast } from "./Toast";
import { ACCEPTED_FILE_TYPES, importFile, pdfPagePictures } from "@/lib/fileImport";
import { MAX_TOTAL_WORDS, saveOwnTale } from "@/lib/firestore";
import { MAX_PHOTO_FILE, MAX_PHOTO_PAGES, readPagePhoto, shrinkPhoto, toWebp } from "@/lib/ownTale";
import { myBooksCopy } from "@/lib/myBooksCopy";
import { ownTaleCopy } from "@/lib/ownTaleCopy";
import { dropPrimedAudio, primeAudio } from "@/lib/primedAudio";
import { firstWords, titleFromText } from "@/lib/quickAdd";
import { quickAddCopy } from "@/lib/quickAddCopy";
import { countWords, MAX_PAGES, prepareTale } from "@/lib/talePrep";
import { readModePath } from "@/lib/myBooks";
import { taleProblem } from "../../server/taleSafety.mjs";

export type QuickSource = "photo" | "text" | "file";
export interface QuickAddHandle { choose: () => void; start: (source: QuickSource) => void }

const MIN_WORDS = 3;
const MAX_FILE_MB = 30;
type Stage = "choose" | "photo" | "text" | "file";
type Shot = { id: string; image: string; state: "waiting" | "reading" | "done" | "empty" | "failed" | "unsafe"; text: string; mature: boolean };
const newId = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);

export const QuickAdd = forwardRef<QuickAddHandle, { profileId: string; onAdded?: () => void }>(function QuickAdd({ profileId, onAdded }, handle) {
  const { user } = useAuth();
  const { language } = useGuidePreferences();
  const c = quickAddCopy[language], m = myBooksCopy[language], t = ownTaleCopy[language];
  const toast = useToast();
  const [, navigate] = useLocation();
  const parent = useParentAccess();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const [stage, setStage] = useState<Stage | null>(null);
  const [text, setText] = useState("");
  const [fileTitle, setFileTitle] = useState("");
  const [shots, setShotsState] = useState<Shot[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [gate, setGate] = useState(false);
  const [full, setFull] = useState(false);
  const shotsRef = useRef<Shot[]>([]);
  const draft = useRef(newId());
  const drainJob = useRef<Promise<void> | null>(null);
  /** Changes when the sheet is closed or started afresh: late answers of the old one are dropped. */
  const run = useRef(0);

  const setShots = (update: (current: Shot[]) => Shot[]) => { shotsRef.current = update(shotsRef.current); setShotsState(shotsRef.current); };
  const patch = (id: string, change: Partial<Shot>) => setShots(current => current.map(shot => shot.id === id ? { ...shot, ...change } : shot));
  const photoText = () => shotsRef.current.filter(shot => shot.state === "done").map(shot => shot.text.trim()).filter(Boolean).join("\n\n");

  function reset() {
    run.current++;
    drainJob.current = null;
    draft.current = newId();
    setShots(() => []);
    setText(""); setFileTitle(""); setNote(null); setBusy(false); setGate(false);
  }
  function close() { reset(); setStage(null); dropPrimedAudio(); }
  useEffect(() => () => { run.current++; }, []);

  function start(source: QuickSource) {
    if (source === "text") { setNote(null); setStage("text"); return; }
    (source === "photo" ? camera : fileInput).current?.click();
  }
  useImperativeHandle(handle, () => ({
    choose: () => { reset(); setStage("choose"); },
    start: source => { reset(); start(source); },
  }));

  /** Reads the waiting pages one after another; a second call joins the one already running. */
  function drain(): Promise<void> {
    drainJob.current ??= (async () => {
      const mine = run.current;
      for (;;) {
        const shot = shotsRef.current.find(item => item.state === "waiting");
        if (!shot) break;
        patch(shot.id, { state: "reading" });
        const read = await readPagePhoto(shot.image, draft.current);
        if (run.current !== mine) return;
        if (read.offline) {
          setNote(read.reason === "limit" ? m.ocrLimit : m.ocrOffline);
          setShots(current => current.map(item => item.id === shot.id || item.state === "waiting" ? { ...item, state: "failed" } : item));
          break;
        }
        const state = read.unsafe ? "unsafe" : read.hasText && read.text.trim() ? "done" : "empty";
        patch(shot.id, { state, text: state === "done" ? read.text : "", mature: read.mature });
      }
      if (run.current === mine) drainJob.current = null;
    })();
    return drainJob.current;
  }

  async function addPhotos(files: File[]) {
    if (!files.length) return;
    const mine = run.current;
    setNote(null);
    setStage("photo");
    const room = MAX_PHOTO_PAGES - shotsRef.current.length;
    if (files.length > room) setNote(m.tooManyPhotos(MAX_PHOTO_PAGES));
    for (const file of files.slice(0, Math.max(0, room))) {
      try {
        if (file.size > MAX_PHOTO_FILE || (file.type && !file.type.startsWith("image/"))) throw new Error("not-a-photo");
        const image = await shrinkPhoto(file);
        if (run.current !== mine) return;
        setShots(current => [...current, { id: newId(), image, state: "waiting", text: "", mature: false }]);
        void drain();
      } catch { if (run.current === mine) setNote(m.photoTooBig); }
    }
  }

  async function readFile(file: File) {
    const mine = run.current;
    setStage("file");
    setNote(null);
    if (file.size > MAX_FILE_MB * 1024 * 1024) { setNote(m.fileTooBig(MAX_FILE_MB)); return; }
    setBusy(true);
    try {
      const result = await importFile(file);
      if (run.current !== mine) return;
      setFileTitle((result.suggestedTitle || file.name.replace(/\.[^.]+$/u, "")).replace(/_+/gu, " ").trim().slice(0, 120));
      if (result.noTextLayer) {
        // A scanned PDF: its pages are read like photos.
        setStage("photo");
        await pdfPagePictures(file, MAX_PHOTO_PAGES, async canvas => {
          const image = await shrinkPhoto(canvas);
          if (run.current !== mine) throw new Error("closed");
          setShots(current => [...current, { id: newId(), image, state: "waiting", text: "", mature: false }]);
          void drain();
        });
        if (!shotsRef.current.length) setNote(t.noTextLayer);
        return;
      }
      if (!result.text.trim()) { setNote(t.fileFailed); return; }
      setText(result.text);
      setStage("text");
    } catch { if (run.current === mine) setNote(t.fileFailed); }
    finally { if (run.current === mine) setBusy(false); }
  }

  async function paste() {
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) throw new Error("empty");
      setText(value);
      setNote(null);
    } catch { setNote(c.pasteFailed); }
  }

  /** Saves the book and opens it already reading. The tap that calls it also wakes the sound. */
  async function listen(unlocked = false) {
    if (!user || busy) return;
    primeAudio();
    const mine = run.current;
    setBusy(true);
    setNote(null);
    try {
      if (stage === "photo") await drain();
      if (run.current !== mine) return;
      const pictures = shotsRef.current;
      const raw = stage === "photo" ? photoText() : text;
      if (stage === "photo" && pictures.some(shot => shot.state === "unsafe")) { setNote(t.unsafe); return; }
      if (countWords(raw) < MIN_WORDS) {
        if (stage !== "photo") setNote(c.tooShort);
        else if (!pictures.some(shot => shot.state === "failed")) setNote(m.noTextAnywhere);
        else setNote(m.ocrOffline);
        return;
      }
      if (pictures.some(shot => shot.mature) && !unlocked && !parent.unlocked) { setGate(true); return; }
      const part = firstWords(raw, MAX_TOTAL_WORDS);
      const tale = prepareTale(part.text);
      const pages = tale.pages.slice(0, MAX_PAGES);
      const title = fileTitle || titleFromText(raw, c.newBook);
      if (taleProblem(title + "\n" + pages.join("\n"))) { setNote(t.unsafe); return; }
      const photo = pictures.find(shot => shot.state === "done");
      const coverUrl = photo ? await toWebp(photo.image).catch(() => null) : null;
      const { id } = await saveOwnTale(user.uid, { title, language: tale.language, pages, band: tale.band, coverEmoji: "📖", coverUrl }, MIN_WORDS);
      if (run.current !== mine) return;
      if (part.cut || tale.pages.length > pages.length) toast({ icon: "📘", title: c.cut(countWords(pages.join(" "))) });
      onAdded?.();
      reset();
      setStage(null);
      navigate(readModePath(id, "listen", profileId) + "&play=1");
    } catch { if (run.current === mine) setNote(t.saveFailed + " " + t.retry); }
    finally { if (run.current === mine) setBusy(false); }
  }

  const reading = shots.findIndex(shot => shot.state === "reading");
  const photoWords = countWords(photoText());
  const sources = [["photo", Camera, c.photo, c.photoHint], ["text", Type, c.text, c.textHint], ["file", FileUp, c.file, c.fileHint]] as const;

  return <>
    <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" aria-label={c.photo} data-quick="camera"
      onChange={event => { const files = [...(event.target.files ?? [])]; event.target.value = ""; void addPhotos(files); }} />
    <input ref={gallery} type="file" accept="image/*" multiple className="hidden" aria-label={c.gallery} data-quick="gallery"
      onChange={event => { const files = [...(event.target.files ?? [])]; event.target.value = ""; void addPhotos(files); }} />
    <input ref={fileInput} type="file" accept={ACCEPTED_FILE_TYPES} className="hidden" aria-label={c.file} data-quick="file"
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void readFile(file); }} />

    {stage && <RoomSheet title={c.title} onClose={close} returnFocus=".child-add" className="quick-add">
      <div className="sheet-toolbar">
        <h2 className="font-display font-extrabold text-xl" lang={language}>{c.title}</h2>
        <CloseButton label={t.close} onClick={close} />
      </div>
      <div className="quick-body" lang={language}>
        {stage === "choose" && <>
          <div className="quick-sources">
            {sources.map(([id, Icon, label, hint]) => <button key={id} type="button" className="mode-card" data-source={id} onClick={() => start(id)}>
              <span className="mode-card-icon" aria-hidden="true"><Icon size={28} strokeWidth={2.4} /></span>
              <span className="mode-card-label">{label}<small>{hint}</small></span>
            </button>)}
          </div>
          <button type="button" className="btn-ghost w-full" onClick={() => gallery.current?.click()}><ImagePlus size={20} strokeWidth={2.4} aria-hidden="true" />{c.gallery}</button>
          <button type="button" className="quick-link" onClick={() => { close(); setFull(true); }}>{c.more}</button>
        </>}

        {stage === "photo" && <>
          <ol className="quick-shots" aria-label={m.photoTitle}>
            {shots.map((shot, i) => <li key={shot.id} data-state={shot.state}>
              <img src={shot.image} alt={m.photoPage(i + 1)} width={84} height={112} />
              <button type="button" className="round-control" aria-label={m.removePhoto(i + 1)} disabled={busy || shot.state === "reading"}
                onClick={() => setShots(current => current.filter(item => item.id !== shot.id))}><Trash2 size={18} strokeWidth={2.4} aria-hidden="true" /></button>
              {["empty", "failed", "unsafe"].includes(shot.state) && <small>{{ empty: m.pageNoText, failed: m.pageFailed, unsafe: m.pageUnsafe }[shot.state as "empty"]}</small>}
            </li>)}
          </ol>
          <p className="quick-status" role="status">{reading >= 0 ? c.reading(reading + 1, shots.length) : photoWords ? c.ready(photoWords) : ""}</p>
          <button type="button" className="btn-primary w-full quick-listen" disabled={busy || !shots.length} onClick={() => void listen()}>
            <Headphones size={24} strokeWidth={2.4} aria-hidden="true" />{busy ? c.opening : c.listen}</button>
          <div className="quick-pair">
            <button type="button" className="btn-ghost" disabled={busy || shots.length >= MAX_PHOTO_PAGES} onClick={() => camera.current?.click()}><Plus size={20} strokeWidth={2.6} aria-hidden="true" />{c.morePages}</button>
            {shots.some(shot => shot.state === "failed")
              ? <button type="button" className="btn-ghost" disabled={busy} onClick={() => { setNote(null); setText(photoText()); setStage("text"); }}><Type size={20} strokeWidth={2.4} aria-hidden="true" />{c.text}</button>
              : <button type="button" className="btn-ghost" disabled={busy || reading >= 0 || !photoWords} onClick={() => { setText(photoText()); setStage("text"); }}><SpellCheck size={20} strokeWidth={2.4} aria-hidden="true" />{c.check}</button>}
          </div>
        </>}

        {stage === "text" && <>
          <label className="tale-label" htmlFor="quick-text">{c.textLabel}</label>
          <textarea id="quick-text" className="input quick-text" value={text} placeholder={c.textPlaceholder} onChange={event => { setText(event.target.value); setNote(null); }} />
          {!text && typeof navigator !== "undefined" && !!navigator.clipboard?.readText && <button type="button" className="btn-ghost w-full" onClick={() => void paste()}>
            <ClipboardPaste size={20} strokeWidth={2.4} aria-hidden="true" />{c.paste}</button>}
          <button type="button" className="btn-primary w-full quick-listen" disabled={busy || !text.trim()} onClick={() => void listen()}>
            <Headphones size={24} strokeWidth={2.4} aria-hidden="true" />{busy ? c.opening : c.listen}</button>
        </>}

        {stage === "file" && <>
          {busy && <p className="quick-status" role="status">{c.fileReading}</p>}
          {!busy && <button type="button" className="btn-primary w-full" onClick={() => fileInput.current?.click()}><FileUp size={22} strokeWidth={2.4} aria-hidden="true" />{c.file}</button>}
        </>}

        {note && <p className="tale-note" data-tone="bad" role="alert">{note}</p>}
        <p className="quick-rights"><ShieldCheck size={18} strokeWidth={2.4} aria-hidden="true" />{c.rights}</p>
      </div>
    </RoomSheet>}
    {gate && <ParentGate purpose="upload" onUnlocked={() => { setGate(false); void listen(true); }} onCancel={() => setGate(false)} />}
    {user && <OwnTaleDialog uid={user.uid} open={full} onClose={() => setFull(false)} onCreated={() => onAdded?.()} />}
  </>;
});
