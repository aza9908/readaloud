/**
 * Building blocks of the campfire shell, drawn in CSS and inline SVG (no image files):
 * wooden plank buttons with screws, gold buttons, pill tabs, the dark copper-edged panel, the coin
 * pill, round stone and wood buttons, the wooden microphone, the level star and the XP bar.
 */
import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";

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

export function CoinMedallion({ coins, label }: { coins: number; label: string }) {
  return <span className="sh-coin-medallion" role="img" aria-label={label}>
    <img {...art("coin-medallion")} alt="" width={95} height={92} draggable={false} /><b aria-hidden="true">{coins}</b>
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

export function LevelBadge({ level, rank, xp, from, to, levelLabel, xpLabel }: { level: number; rank: string; xp: number; from: number; to: number; levelLabel: string; xpLabel: string }) {
  return <div className="sh-level" role="group" aria-label={`${levelLabel} · ${rank} · ${xpLabel} ${xp - from} / ${to - from}`}>
    <span className="sh-star" aria-hidden="true"><img {...art("level-star")} alt="" width={127} height={132} draggable={false} /><b className="sh-star-num">{level}</b></span>
    <div className="sh-level-plates" aria-hidden="true">
      <span className="sh-rank"><span className="sh-emoji">🔥</span>{rank}</span>
      <span className="sh-xp"><b>{xp - from} / {to - from}</b></span>
    </div>
  </div>;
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
