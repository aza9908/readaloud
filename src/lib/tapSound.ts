/**
 * tapSound.ts — playful sounds on every button press across Bookser, a different one for each
 * kind of button, so a child learns them by ear: a rising sparkle to start reading, a whoosh for
 * pages, a bubble pop for tiles, a low boop to close or go back, a tick for small toggles.
 *
 * Synthesised with Web Audio (no files to download), started on pointerdown so it lands
 * with the finger, and silent when the parent turned sound effects off in Shyraq's settings.
 */
import { useForPlayback } from "./audioSession";

const PREFERENCES = "bookser.guide.preferences";
let context: AudioContext | null = null;
let last = 0;

type Kind = "start" | "page" | "tile" | "back" | "listen" | "toggle" | "pop";
/** Sounds played by the app itself, not by a tap: coins landing in the wallet. */
export type EffectKind = "coins";

function effectsOn(): boolean {
  try { return JSON.parse(localStorage.getItem(PREFERENCES) || "{}").effects !== false; }
  catch { return true; }
}

function audio(): AudioContext | null {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  useForPlayback();
  context ??= new Ctx();
  if (context.state !== "running") void context.resume();
  return context;
}

/** One short note: frequency glide, volume envelope, waveform. */
function note(ctx: AudioContext, at: number, from: number, to: number, length: number, volume: number, type: OscillatorType = "sine") {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + length * .7);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + .006);
  gain.gain.exponentialRampToValueAtTime(.0001, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length + .02);
}

function whoosh(ctx: AudioContext, at: number) {
  const length = .16;
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / data.length);
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  source.buffer = buffer;
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(700, at);
  filter.frequency.exponentialRampToValueAtTime(2600, at + length);
  filter.Q.value = 1.4;
  gain.gain.value = .12;
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(at);
}

/**
 * Coins collected: a bright four-note sparkle (C6 E6 G6 C7, bell-like partials) with a soft
 * jingle underneath, about 0.75 s in all. Triangle for the body, a quiet sine an octave up for shine.
 */
function coins(ctx: AudioContext, at: number) {
  const steps = [1046.5, 1318.5, 1568, 2093];
  steps.forEach((f, i) => {
    const t = at + i * .075;
    note(ctx, t, f, f * 1.004, .32, .11, "triangle");
    note(ctx, t + .004, f * 2, f * 2.01, .16, .035);
  });
  // Two little chimes as the coins settle.
  note(ctx, at + .36, 2637, 2620, .28, .05);
  note(ctx, at + .46, 3136, 3110, .3, .04);
}

const EFFECTS: Record<EffectKind, (ctx: AudioContext, at: number) => void> = { coins };

/** Play one of the app's own effects (not tied to a tap). Silent when effects are off. */
export function playEffect(kind: EffectKind) {
  if (!effectsOn()) return;
  try {
    const ctx = audio();
    if (ctx) EFFECTS[kind](ctx, ctx.currentTime);
  } catch { /* Sound is a nicety. */ }
}

const SOUNDS: Record<Kind, (ctx: AudioContext, at: number) => void> = {
  // Three rising notes: "let's go!"
  start: (ctx, at) => { [523, 659, 784].forEach((f, i) => note(ctx, at + i * .065, f, f * 1.02, .14, .13, "triangle")); },
  page: (ctx, at) => { whoosh(ctx, at); note(ctx, at + .07, 990, 1320, .09, .06); },
  tile: (ctx, at) => note(ctx, at, 420, 900, .13, .15),
  back: (ctx, at) => note(ctx, at, 520, 300, .14, .12, "triangle"),
  listen: (ctx, at) => { note(ctx, at, 784, 1046, .12, .1); note(ctx, at + .08, 1046, 1318, .16, .08); },
  toggle: (ctx, at) => note(ctx, at, 1500, 1400, .05, .08, "square"),
  pop: (ctx, at) => note(ctx, at, 660, 1050, .11, .11),
};

function kindOf(target: Element): Kind {
  if (target.matches(".btn-primary, .world-primary, .warmup-offer")) return "start";
  if (target.matches(".reader-page-arrow, [aria-label*='страница' i], [aria-label*='бет' i], [aria-label*='page' i]")) return "page";
  if (target.matches(".reader-listen-page, .shyraq-listen-hero, .tricky-say, [aria-label*='Послушать'], [aria-label*='тыңда' i]")) return "listen";
  if (target.matches(".reader-tile, .reader-bookmark, .world-card, .book-card")) return "tile";
  if (target.matches("[aria-label*='Закрыть'], [aria-label*='Назад'], [aria-label*='Close'], .close-button, .reader-pause")) return "back";
  if (target.matches("[role='tab'], [aria-pressed], [role='switch'], .round-control, summary")) return "toggle";
  return "pop";
}

/** Install once at startup. */
export function installTapSounds() {
  document.addEventListener("pointerdown", event => {
    const target = (event.target as Element | null)?.closest?.("button, [role='button'], a[href], [role='tab'], summary");
    if (!target || (target as HTMLButtonElement).disabled || target.getAttribute("aria-disabled") === "true") return;
    // A synthetic pop just before the giggle can start the voice detector.
    if (target.matches(".shyraq-talk-art")) return;
    if (event.timeStamp - last < 60 || !effectsOn()) return;
    last = event.timeStamp;
    try {
      const ctx = audio();
      if (ctx) SOUNDS[kindOf(target)](ctx, ctx.currentTime);
    } catch { /* Sound is a nicety. */ }
  }, { capture: true, passive: true });
}
