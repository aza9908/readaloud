/**
 * tapSound.ts — a soft "pop" on every button press across Bookser.
 *
 * Synthesised with Web Audio (no files to download), started on pointerdown so it lands
 * with the finger, and silent when the parent turned sound effects off in Shyraq's settings.
 * Primary actions get a slightly brighter pop than small controls, so the big button
 * "feels" bigger to a child.
 */
const PREFERENCES = "bookser.guide.preferences";
let context: AudioContext | null = null;
let last = 0;

function effectsOn(): boolean {
  try { return JSON.parse(localStorage.getItem(PREFERENCES) || "{}").effects !== false; }
  catch { return true; }
}

function pop(bright: boolean) {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  context ??= new Ctx();
  if (context.state === "suspended") void context.resume();
  const now = context.currentTime;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = "sine";
  const start = bright ? 880 : 660;
  osc.frequency.setValueAtTime(start, now);
  osc.frequency.exponentialRampToValueAtTime(start * 1.6, now + .045);
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(bright ? .16 : .11, now + .006);
  gain.gain.exponentialRampToValueAtTime(.0001, now + .11);
  osc.connect(gain).connect(context.destination);
  osc.start(now);
  osc.stop(now + .12);
}

/** Install once at startup. */
export function installTapSounds() {
  document.addEventListener("pointerdown", event => {
    const target = (event.target as Element | null)?.closest?.("button, [role='button'], a[href], [role='tab'], summary");
    if (!target || (target as HTMLButtonElement).disabled || target.getAttribute("aria-disabled") === "true") return;
    if (event.timeStamp - last < 60 || !effectsOn()) return;
    last = event.timeStamp;
    try { pop(target.matches(".btn-primary, .world-primary, .warmup-offer, .tricky-say")); } catch { /* Sound is a nicety. */ }
  }, { capture: true, passive: true });
}
