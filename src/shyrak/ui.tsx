/**
 * Building blocks of the campfire shell, drawn in CSS and inline SVG (no image files):
 * wooden plank buttons with screws, gold buttons, pill tabs, the dark copper-edged panel, the coin
 * pill, round stone and wood buttons, the wooden microphone, the level star and the XP bar.
 */
import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";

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
const ICON_PATHS: Record<RoundIcon, ReactNode> = {
  book: <><path d="M4 7c4-1.6 7-1.2 10 1v14c-3-2-6-2.4-10-1z" fill="#f4ecdc" stroke="#5b4a3a" strokeWidth="1.4" /><path d="M24 7c-4-1.6-7-1.2-10 1v14c3-2 6-2.4 10-1z" fill="#e8dcc6" stroke="#5b4a3a" strokeWidth="1.4" /><path d="M7 11h4M7 14h4M17 11h4M17 14h4" stroke="#9b8b78" strokeWidth="1.2" /></>,
  talk: <path d="M14 5c6 0 10 3.6 10 8s-4 8-10 8c-1.2 0-2.3-.1-3.3-.4L5 23l1.4-4.5C4.9 17 4 15.1 4 13c0-4.4 4-8 10-8z" fill="#c9bfb2" stroke="#4b4038" strokeWidth="1.4" />,
  music: <path d="M11 20.5V8l12-3v12.5M11 20.5a3 2.6 0 1 1-6 0 3 2.6 0 0 1 6 0zM23 17.5a3 2.6 0 1 1-6 0 3 2.6 0 0 1 6 0z" fill="#d9d0c3" stroke="#4b4038" strokeWidth="1.5" strokeLinejoin="round" />,
  "music-off": <><path d="M11 20.5V8l12-3v12.5M11 20.5a3 2.6 0 1 1-6 0 3 2.6 0 0 1 6 0zM23 17.5a3 2.6 0 1 1-6 0 3 2.6 0 0 1 6 0z" fill="#8f877c" stroke="#4b4038" strokeWidth="1.5" strokeLinejoin="round" /><path d="M4 4l20 20" stroke="#e9604a" strokeWidth="2.4" strokeLinecap="round" /></>,
  back: <path d="M17 6l-8 8 8 8" fill="none" stroke="#f4ecdc" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />,
};

export function RoundButton({ icon, label, active, tone = "stone", onClick, pressed }: { icon: RoundIcon; label: string; active?: boolean; tone?: "stone" | "wood"; onClick: () => void; pressed?: boolean }) {
  return <button type="button" className="sh-round" data-tone={tone} data-active={active || undefined} aria-label={label} title={label}
    aria-pressed={pressed} onClick={onClick}>
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">{ICON_PATHS[icon]}</svg>
  </button>;
}

export function MicButton({ label, hint, onClick, live }: { label: string; hint: string; onClick: () => void; live?: boolean }) {
  return <div className="sh-mic-wrap">
    <button type="button" className="sh-mic" data-live={live || undefined} aria-label={label} onClick={onClick}>
      <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
        <rect x="15" y="6" width="10" height="18" rx="5" fill="#f4e7cf" />
        <path d="M10 19a10 10 0 0 0 20 0M20 29v5M15 34h10" fill="none" stroke="#f4e7cf" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M6 15c-1.4 2.6-1.4 5.4 0 8M34 15c1.4 2.6 1.4 5.4 0 8" fill="none" stroke="#f4e7cf" strokeWidth="2" strokeLinecap="round" opacity=".7" />
      </svg>
    </button>
    <span className="sh-mic-hint" aria-hidden="true">{hint}</span>
  </div>;
}

export function LevelBadge({ level, rank, xp, from, to, levelLabel, xpLabel }: { level: number; rank: string; xp: number; from: number; to: number; levelLabel: string; xpLabel: string }) {
  const share = Math.max(0, Math.min(1, (xp - from) / (to - from)));
  return <div className="sh-level" role="group" aria-label={`${levelLabel} · ${rank} · ${xpLabel} ${xp - from} / ${to - from}`}>
    <svg className="sh-star" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id="shstar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe9a3" /><stop offset="1" stopColor="#b77a22" /></linearGradient>
        <radialGradient id="shcore" cx=".4" cy=".35" r=".7"><stop offset="0" stopColor="#d9672e" /><stop offset="1" stopColor="#6b2412" /></radialGradient>
      </defs>
      <path d="M50 2l9 17 18-8-2 19 19 5-13 14 13 14-19 5 2 19-18-8-9 17-9-17-18 8 2-19-19-5 13-14L6 35l19-5-2-19 18 8z" fill="url(#shstar)" stroke="#6e4512" strokeWidth="2" />
      <circle cx="50" cy="50" r="27" fill="url(#shcore)" stroke="#f3d28a" strokeWidth="3" />
      <text x="50" y="62" textAnchor="middle" className="sh-star-num">{level}</text>
    </svg>
    <div className="sh-level-plates" aria-hidden="true">
      <span className="sh-rank"><i className="sh-rank-flame" />{rank}</span>
      <span className="sh-xp"><span className="sh-xp-tag">XP</span><span className="sh-xp-bar"><i style={{ transform: `scaleX(${share})` }} /></span><b>{xp - from} / {to - from}</b></span>
    </div>
  </div>;
}

export function Hourglass() {
  return <svg width="30" height="38" viewBox="0 0 30 38" aria-hidden="true">
    <rect x="2" y="1" width="26" height="4" rx="2" fill="#a77a3a" /><rect x="2" y="33" width="26" height="4" rx="2" fill="#a77a3a" />
    <path d="M6 5c0 9 8 10 8 14s-8 5-8 14h18c0-9-8-10-8-14s8-5 8-14z" fill="#e9eef5" fillOpacity=".25" stroke="#d7dde6" strokeWidth="1.4" />
    <path d="M9 31c1-4 5-5 6-7 1 2 5 3 6 7z" fill="#f0c36a" />
  </svg>;
}

export function FlameIcon({ lit = true }: { lit?: boolean }) {
  return <svg width="32" height="38" viewBox="0 0 32 38" aria-hidden="true" data-lit={lit || undefined} className="sh-flame-icon">
    <defs><linearGradient id="shfl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffd25c" /><stop offset=".55" stopColor="#ff8a1e" /><stop offset="1" stopColor="#e2440f" /></linearGradient></defs>
    <path d="M16 2c2 7 10 10 10 20a10 10 0 0 1-20 0c0-5 3-8 5-10 0 4 2 6 4 6-2-6 1-12 1-16z" fill="url(#shfl)" />
    <path d="M16 20c1 3 5 4 5 8a5 5 0 0 1-10 0c0-2 1-3 2-4 0 1.4 1 2.4 2 2.4-.6-2.4.4-4.6 1-6.4z" fill="#ffe7a1" />
  </svg>;
}

export function QuestScroll({ label, fresh, onClick }: { label: string; fresh: boolean; onClick: () => void }) {
  return <button type="button" className="sh-scroll" onClick={onClick} aria-label={label}>
    <svg width="96" height="64" viewBox="0 0 96 64" aria-hidden="true">
      <defs><linearGradient id="shpaper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fbf0d6" /><stop offset="1" stopColor="#d9be8c" /></linearGradient></defs>
      <rect x="14" y="14" width="66" height="34" rx="6" fill="url(#shpaper)" stroke="#9a7443" strokeWidth="1.5" transform="rotate(-12 48 32)" />
      <ellipse cx="16" cy="38" rx="9" ry="13" fill="#f3e3bd" stroke="#9a7443" strokeWidth="1.5" transform="rotate(-12 48 32)" />
      <ellipse cx="80" cy="24" rx="8" ry="12" fill="#e9d3a4" stroke="#9a7443" strokeWidth="1.5" transform="rotate(-12 48 32)" />
      <path d="M46 14l8 36" stroke="#b42a1f" strokeWidth="6" transform="rotate(-12 48 32)" />
      <circle cx="51" cy="32" r="9.5" fill="#c0301f" stroke="#7d160d" strokeWidth="1.5" />
      <path d="M51 26c1.6 2.4 4 3.6 4 6.4a4 4 0 0 1-8 0c0-1.6 1-2.6 1.8-3.2 0 1 .6 1.8 1.4 1.8-.4-1.8.4-3.4.8-5z" fill="#ff8c6d" />
    </svg>
    {fresh && <span className="sh-scroll-badge" aria-hidden="true">!</span>}
    <span className="sh-scroll-label">{label}</span>
  </button>;
}
