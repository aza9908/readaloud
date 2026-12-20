/**
 * Building blocks of the campfire shell, drawn in CSS and inline SVG (no image files):
 * wooden plank buttons with screws, gold buttons, pill tabs, the dark copper-edged panel, the coin
 * pill, round stone and wood buttons, the wooden microphone, the level star and the XP bar.
 */
import { forwardRef, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Gift } from "lucide-react";

const UI = "/shyrak/ui/";
const art = (name: string) => ({ src: `${UI}${name}@2x.webp`, srcSet: `${UI}${name}.webp 1x, ${UI}${name}@2x.webp 2x` });

export function Coin({ size = 22 }: { size?: number }) {
  return <svg className="sh-coin" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <defs><radialGradient id="shc" cx=".38" cy=".32" r=".8"><stop offset="0" stopColor="#fff3b0" /><stop offset=".5" stopColor="#f2c14e" /><stop offset="1" stopColor="#b9781c" /></radialGradient></defs>
    <circle cx="16" cy="16" r="14.5" fill="url(#shc)" stroke="#7a4a10" strokeWidth="1.6" />
    <circle cx="16" cy="16" r="10" fill="none" stroke="#c88a26" strokeWidth="1.4" />
    <path d="M16 10.5v11M10.5 16h11" stroke="#9a5f12" strokeWidth="2.6" strokeLinecap="round" />
  </svg>;
}

export const WoodButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }>(
  function WoodButton({ children, className = "", ...rest }, ref) {
    return <button ref={ref} type="button" {...rest} className={"sh-wood " + className}><span className="sh-screws" aria-hidden="true" />{children}</button>;
  });

export function GoldButton({ children, className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  return <button type="button" {...rest} className={"sh-gold " + className}>{children}</button>;
}

/** Coins on the medallion: the full number up to 9 999, then «12,4K» / «124K» / «1,2M» (the full value stays in the label). */
export function coinShort(coins: number, language = "ru") {
  const n = Math.max(0, Math.floor(Number.isFinite(coins) ? coins : 0));
  if (n < 10000) return String(n);
  const sep = language === "en" ? "." : ",";
  const short = (value: number, unit: string) => {
    const text = value < 100 ? (Math.floor(value * 10) / 10).toFixed(1).replace(/\.0$/, "") : String(Math.floor(value));
    return text.replace(".", sep) + unit;
  };
  return n < 1e6 ? short(n / 1000, "K") : short(n / 1e6, "M");
}

/**
 * The HUD's coin medallion, also the coins' landing place ([data-coin-target], PageCoins / CoinBurst). When the
 * count grows (a page paid), it waits for the flying coins (~0.6 s), then counts up in 0.4 s with a small bounce
 * and a «+N» rising beside it; with reduced motion the number changes at once and only «+N» fades. View only:
 * the coins themselves are awarded in firestore.ts and arrive here as the new total.
 */
export function CoinMedallion({ coins, label, language, target = true, className = "" }: { coins: number; label: string; language?: string; target?: boolean; className?: string }) {
  const text = coinShort(coins, language);
  const countRef = useRef<HTMLElement>(null);
  const shown = useRef(coins);
  const [gain, setGain] = useState<{ n: number; key: number } | null>(null);
  const boxRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const from = shown.current, to = coins;
    shown.current = to;
    const el = countRef.current;
    if (!el || to <= from) return;
    setGain({ n: to - from, key: Date.now() });
    const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) return;
    el.textContent = coinShort(from, language);
    let frame = 0;
    const wait = window.setTimeout(() => {
      const start = performance.now();
      boxRef.current?.animate?.([{ transform: "scale(1)" }, { transform: "scale(1.14)" }, { transform: "scale(1)" }],
        { duration: 420, easing: "cubic-bezier(.34, 1.56, .64, 1)" });
      const step = (now: number) => {
        const k = Math.min(1, (now - start) / 400);
        el.textContent = coinShort(Math.round(from + (to - from) * (1 - (1 - k) ** 3)), language);
        if (k < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }, 600);
    return () => { window.clearTimeout(wait); cancelAnimationFrame(frame); el.textContent = coinShort(to, language); };
  }, [coins, language]);
  return <span ref={boxRef} className={"sh-coin-medallion " + className} role="img" aria-label={label} data-coin-target={target ? "" : undefined}>
    <img {...art("coin-medallion")} alt="" width={95} height={89} draggable={false} />
    <b ref={countRef} className="sh-coin-count" aria-hidden="true" data-len={text.length}>{text}</b>
    {gain && <i className="sh-coin-gain" key={gain.key} aria-hidden="true" onAnimationEnd={() => setGain(null)}>+{gain.n}</i>}
  </span>;
}

export function CoinPill({ coins, label }: { coins: number; label: string }) {
  return <span className="sh-coin-pill" role="img" aria-label={label}><Coin size={24} /><b aria-hidden="true">{coins}</b></span>;
}

export function PillTabs<T extends string>({ tabs, current, onChange, label }: { tabs: { id: T; label: string }[]; current: T; onChange: (id: T) => void; label: string }) {
  return <div className="sh-tabs" role="tablist" aria-label={label}>
    {tabs.map(tab => <button key={tab.id} type="button" role="tab" id={"sh-tab-" + tab.id} aria-selected={tab.id === current}
      aria-controls={"sh-panel-" + tab.id} tabIndex={tab.id === current ? 0 : -1} className="sh-pill" onClick={() => onChange(tab.id)}
      onKeyDown={event => {
        const i = tabs.findIndex(t => t.id === current);
        const next = event.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : event.key === "ArrowLeft" ? tabs[(i - 1 + tabs.length) % tabs.length] : null;
        if (next) { event.preventDefault(); onChange(next.id); document.getElementById("sh-tab-" + next.id)?.focus(); }
      }}>{tab.label}</button>)}
  </div>;
}

/** A modal panel: native <dialog> for focus trapping and Esc, closed by × or the backdrop. */
export function Panel({ open, onClose, labelledBy, className = "", children }: { open: boolean; onClose: () => void; labelledBy: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog ref={ref} className={"sh-panel " + className} aria-labelledby={labelledBy}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === ref.current) onClose(); }}>
    {open && children}
  </dialog>;
}

export function CloseX({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="sh-close" aria-label={label} title={label} onClick={onClick}>
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
  </button>;
}

export type RoundIcon = "book" | "talk" | "music" | "music-off" | "back";
const ROUND_ART: Partial<Record<RoundIcon, string>> = { book: "btn-book", talk: "btn-talk", music: "btn-music", "music-off": "btn-music" };

/** Round HUD buttons: the owner's stone and wood buttons (screenshot 06); the active one gets the gold ring. */
export function RoundButton({ icon, label, active, tone = "stone", onClick, pressed }: { icon: RoundIcon; label: string; active?: boolean; tone?: "stone" | "wood"; onClick: () => void; pressed?: boolean }) {
  const name = ROUND_ART[icon];
  return <button type="button" className="sh-round" data-tone={tone} data-art={name ? "" : undefined} data-icon={icon} data-active={active || undefined}
    aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>
    {name ? <img {...art(name)} alt="" width={90} height={90} draggable={false} />
      : <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M17 6l-8 8 8 8" fill="none" stroke="#f4ecdc" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>}
  </button>;
}

export function MicButton({ label, hint, onClick, live }: { label: string; hint: string; onClick: () => void; live?: boolean }) {
  return <div className="sh-mic-wrap">
    <button type="button" className="sh-mic" data-live={live || undefined} aria-label={label} onClick={onClick}>
      <img {...art("btn-mic")} alt="" width={103} height={103} draggable={false} />
    </button>
    <span className="sh-mic-hint" aria-hidden="true">{hint}</span>
  </div>;
}

/** «Маркет»: the owner's plank as it is in Russian; other languages write the word on the wooden plank. */
export function MarketButton({ label, language, onClick }: { label: string; language: string; onClick: () => void }) {
  if (language === "ru") return <button type="button" className="sh-market-button sh-market-art" aria-label={label} onClick={onClick}>
    <img {...art("market-plank-ru")} alt="" width={223} height={76} draggable={false} />
  </button>;
  return <WoodButton className="sh-market-button" onClick={onClick}>{label}</WoodButton>;
}

/**
 * Level badge: one ornament in one coordinate system (1 unit = 1 pixel of the owner's screenshot 06, see
 * scripts/shyrak-media/hudbadge.py and the --u rules in art.css). The ribbon and the XP plate are three pieces
 * each (start under the star, a stretching middle, the arrow end) and grow with the rank and the XP text; the
 * star with its XP hex lies on top of their starts, so they never come apart at any size or screen density.
 */
export function LevelBadge({ level, rank, xp, from, to, levelLabel, xpLabel, gifts }: {
  level: number; rank: string; xp: number; from: number; to: number; levelLabel: string; xpLabel: string;
  gifts?: { label: string; fresh: boolean; open: () => void };
}) {
  const label = `${levelLabel} · ${rank} · ${xpLabel} ${xp - from} / ${to - from}`;
  const badge = <>
    <span className="sh-lv-plates" aria-hidden="true">
      <span className="sh-lv-rank"><span className="sh-lv-text"><span className="sh-emoji">🔥</span>{rank}</span></span>
      <span className="sh-lv-xp"><b className="sh-lv-text">{xp - from} / {to - from}</b></span>
    </span>
    <span className="sh-lv-emblem" aria-hidden="true">
      <img {...art("level-emblem")} alt="" width={135} height={136} draggable={false} />
      <b className="sh-lv-num" data-len={String(level).length}>{level}</b>
    </span>
  </>;
  if (!gifts) return <div className="sh-level" role="group" aria-label={label}>{badge}</div>;
  return <button type="button" className="sh-level" title={gifts.label} aria-label={gifts.label + " · " + label}
    aria-haspopup="dialog" onClick={gifts.open}>
    {badge}
    <span className="xp-badge" data-new={gifts.fresh || undefined} aria-hidden="true">
      <Gift strokeWidth={2.4}/>{gifts.fresh && <span className="xp-dot"/>}
    </span>
  </button>;
}

export function Hourglass() {
  return <span className="sh-emoji sh-stat-icon" aria-hidden="true">⏳</span>;
}

/** The prototype's flame icon is the system 🔥 emoji (identical on iPhone and iPad). */
export function FlameIcon({ lit = true }: { lit?: boolean }) {
  return <span className="sh-emoji sh-flame-icon" data-lit={lit || undefined} aria-hidden="true">🔥</span>;
}

export function QuestScroll({ label, fresh, onClick }: { label: string; fresh: boolean; onClick: () => void }) {
  return <button type="button" className="sh-scroll" onClick={onClick} aria-label={label}>
    <img {...art("quest-scroll")} alt="" width={155} height={91} draggable={false} />
    {fresh && <span className="sh-scroll-badge" aria-hidden="true">!</span>}
    <span className="sh-scroll-label">{label}</span>
  </button>;
}

/**
 * «Сканировать книгу»: a gold lens on a wooden rim with a dark plate under it, beside the quest scroll and
 * the microphone. One tap opens the photo step of «Добавить свою книгу» (owner 2026-12-18).
 */
export function ScanBookButton({ label, title, onClick }: { label: string; title: string; onClick: () => void }) {
  return <button type="button" className="sh-scan" title={title} onClick={onClick}>
    <span className="sh-scan-lens" aria-hidden="true">
      <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" /><circle cx="12" cy="13" r="3.5" />
      </svg>
      <span className="sh-scan-plus">+</span>
    </span>
    <span className="sh-scan-label">{label}</span>
  </button>;
}
