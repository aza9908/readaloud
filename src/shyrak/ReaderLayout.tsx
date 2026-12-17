/**
 * The reader in the campfire shell (VITE_SHELL=shyrak): the same scene as home. The page picture
 * fills the left part and fades to dark under the text; the HUD keeps only what reading needs; the text is large on the
 * right; Bookser's line is the green pill; the wooden mic starts and pauses reading.
 *
 * Presentation only. Every element passed in `els` is the reader's own element (ReadingPage builds
 * them once for both layouts): ReadingSurface/KaraokeText, the guide, page coins, the page nav, the
 * live row, the start button and the tools, with the same props, handlers and DOM. Nothing here
 * touches the reading engine; the tools that the classic reader shows in its dock sit in «Ещё».
 */
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import "./shyrak.css";
import "./reader.css";
import "./art.css";
import { useGuidePreferences } from "@/components/GuidePreferences";
import { TYPE_MAX, TYPE_MIN } from "@/lib/readerSettings";
import { ThemeToggle } from "@/components/ThemeToggle";
import "./light.css";
import type { ReaderCopy } from "@/lib/readerCopy";
import type { Book, ChildProfile, Language } from "@/lib/types";
import { SHYRAK_COPY } from "./copy";
import { SHYRAK_ASSETS } from "./assets";
import { CoinMedallion, FlameIcon, QuestScroll, RoundButton, WoodButton } from "./ui";

const QuestModal = lazy(() => import("./QuestModal"));

export interface ReaderEls {
  mission: ReactNode; surface: ReactNode; gloss: ReactNode; scene: ReactNode; guide: ReactNode;
  rewards: ReactNode; pageNav: ReactNode; status: ReactNode; go: ReactNode; tools: ReactNode;
}

export interface ShyrakReaderProps {
  els: ReaderEls;
  book: Book; profile: ChildProfile; page: number; coins: number; percent: number;
  finished: boolean; listening: boolean; starting: boolean;
  ui: ReaderCopy; guideLanguage: Language;
  fontSize: number; adjustType: (delta: number) => void;
  back: () => void; talk?: () => void; prev: () => void; next: () => void; pageReady: boolean;
  showSource?: () => void;
}

export function ShyrakReaderLayout(p: ShyrakReaderProps) {
  const prefs = useGuidePreferences();
  const c = SHYRAK_COPY[p.guideLanguage] ?? SHYRAK_COPY.ru;
  const [more, setMore] = useState(false);
  const [quest, setQuest] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  // «Ещё» closes when reading starts and on a tap outside it.
  useEffect(() => { if (p.listening) setMore(false); }, [p.listening]);
  useEffect(() => {
    if (!more) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && !moreRef.current?.contains(target) && !(target as Element).closest?.("[role=dialog], .room-sheet")) setMore(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [more]);

  const last = p.page === p.book.pages.length - 1;

  // A horizontal swipe on the text turns the page (not while reading aloud).
  const touch = useRef<{ x: number; y: number } | null>(null);
  return <div className="sh-reader-frame"
    onTouchStart={event => { const t = event.touches[0]; touch.current = t ? { x: t.clientX, y: t.clientY } : null; }}
    onTouchEnd={event => {
      const start = touch.current, t = event.changedTouches[0];
      touch.current = null;
      if (!start || !t || p.listening || p.starting || p.finished) return;
      const dx = t.clientX - start.x, dy = t.clientY - start.y;
      if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * .6) return;
      if (dx < 0) p.next(); else if (p.page > 0) p.prev();
    }}>
    {/* The page picture, full-bleed on the left (portrait: on top); the forest when the page has none. */}
    <div className="sh-reader-scene" aria-hidden={false}>
      <img className="sh-reader-fallback" src={SHYRAK_ASSETS.forest.poster} alt="" decoding="async" />
      {p.els.scene}
      {/* Page turns at the screen edges (portrait: the picture's lower corners). */}
      {!p.finished && <>
        <button type="button" className="sh-edge sh-edge-prev" disabled={p.page === 0} aria-label={p.ui.prev} title={p.ui.prev} onClick={p.prev}>
          <ChevronLeft size={30} aria-hidden="true" />
        </button>
        <button type="button" className="sh-edge sh-edge-next" data-ready={p.pageReady || undefined}
          aria-label={last ? p.ui.finish : p.pageReady ? p.ui.next : p.ui.unchecked} title={p.pageReady ? p.ui.next : p.ui.unchecked} onClick={p.next}>
          <ChevronRight size={30} aria-hidden="true" />
        </button>
      </>}
    </div>

    <header className="sh-hud sh-reader-hud">
      <div className="sh-hud-left">
        {/* Back saves the bookmark and leaves: the same action as «Отложить», so it carries its name. */}
        <span className="sh-back"><RoundButton icon="back" tone="wood" label={p.ui.stopTitle} onClick={p.back} /></span>
      </div>
      <div className="sh-hud-right">
        <div className="sh-hud-row sh-modes" role="group">
          <CoinMedallion coins={p.coins} label={c.coins(p.coins)} />
          {p.talk && <RoundButton icon="talk" label={c.talkMode} onClick={p.talk} />}
          <RoundButton icon={prefs.spoken ? "music" : "music-off"} label={prefs.spoken ? c.voiceOff : c.voiceOn} pressed={prefs.spoken}
            onClick={() => prefs.setSpoken(!prefs.spoken)} />
        </div>
      </div>
    </header>

    <main className="reader-page sh-reader-page" id="reader-passage" tabIndex={-1}>
      <div className="sh-reader-caption">
        <span className="sh-caption"><span lang={p.book.language}>{p.book.title}</span> · <span className="reader-page-caption">{p.ui.pageOf(p.page + 1, p.book.pages.length)}</span></span>
        {p.els.rewards}
        <div role="progressbar" aria-label={p.ui.progressLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent}
          aria-valuetext={p.ui.progressText(p.percent, p.page + 1, p.book.pages.length)} className="sh-reader-progress">
          <i style={{ transform: `scaleX(${Math.max(0, Math.min(100, p.percent)) / 100})` }} />
        </div>
      </div>
      {p.els.mission}
      {p.els.surface}
      {p.els.gloss}
    </main>

    {!p.finished && <footer className="reader-controls sh-reader-dock" aria-label={p.ui.controls} data-stay-visible={p.listening}>
      <div className="sh-reader-guide"><FlameIcon />{p.els.guide}</div>
      <div className="sh-reader-status">{p.els.status}</div>
      <div className="sh-reader-actions">
        <div className="sh-more" ref={moreRef}>
          <WoodButton className="sh-more-toggle" aria-expanded={more} aria-controls="sh-more-menu" onClick={() => setMore(open => !open)}>{c.more}</WoodButton>
          <div className="sh-more-menu" id="sh-more-menu" role="group" aria-label={c.more} hidden={!more}>
            {p.els.pageNav}
            <div className="type-controls sh-type" role="group" aria-label={p.ui.typeSize}>
              <button type="button" disabled={p.fontSize <= TYPE_MIN} onClick={() => p.adjustType(-2)}
                aria-label={p.ui.smallerTitle} title={p.ui.smallerTitle} aria-controls="reader-passage"><ZoomOut size={22} aria-hidden="true" /></button>
              <output aria-label={p.ui.fontSize} aria-live="polite">{p.fontSize}<span className="sr-only"> {p.ui.pixels}</span></output>
              <button type="button" disabled={p.fontSize >= TYPE_MAX} onClick={() => p.adjustType(2)}
                aria-label={p.ui.largerTitle} title={p.ui.largerTitle} aria-controls="reader-passage"><ZoomIn size={22} aria-hidden="true" /></button>
            </div>
            {!p.listening && p.els.tools}
            <div className="sh-more-row"><ThemeToggle /></div>
            {p.showSource && <button type="button" className="reader-credit sh-more-link" aria-haspopup="dialog" onClick={p.showSource}>{p.ui.source}</button>}
          </div>
        </div>
        <QuestScroll label={c.quest} fresh={p.percent === 0} onClick={() => setQuest(true)} />
        <div className="sh-reader-mic">
          {/* While reading, the pause button (fixed) stands in this slot, so the hint keeps its place under it. */}
          {!p.listening ? <div className="reader-command-group">{p.els.go}</div> : <span className="sh-mic-slot" aria-hidden="true" />}
          <span className="sh-mic-hint" aria-hidden="true">{p.listening ? c.micPause : c.micRead}</span>
        </div>
      </div>
    </footer>}

    <Suspense fallback={null}>
      {quest && <QuestModal open={quest} onClose={() => setQuest(false)} book={p.book}
        node={{ bookId: p.book.id, title: p.book.title, state: "current", reason: "open", percent: p.percent, block: null }}
        onStart={() => setQuest(false)} />}
    </Suspense>
  </div>;
}
