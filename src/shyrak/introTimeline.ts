import type { Language } from "@/lib/types";
import timing from "./introTiming.json";

export const boundaries = timing.boundaries;
export const durationMs = boundaries[boundaries.length - 1];
export const introExitMs = 520;

// Finish only in the foreground. The CSS transition may have already completed
// while iOS suspended the web view, so never add a second wait on return.
export function scheduleIntroExit(complete: () => void) {
  const deadline = performance.now() + introExitMs;
  let timer: number | undefined;
  function cancel() {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", schedule);
  }
  function schedule() {
    window.clearTimeout(timer);
    if (!document.hidden) timer = window.setTimeout(() => {
      if (document.hidden) return;
      cancel();
      complete();
    }, Math.max(0, deadline - performance.now()));
  }
  document.addEventListener("visibilitychange", schedule);
  schedule();
  return cancel;
}

// Horizontal centre of each shot when a portrait display crops the film.
// Ease across the cut itself, including the 40-frame dissolve into the house.
const focus = [64, 78, 50, 21, 33, 39];
export function introFocus(ms: number) {
  for (let i = 1; i < focus.length; i++) {
    const half = i === 1 ? 20000 / 30 : 600;
    const delta = ms - boundaries[i];
    if (delta <= -half) return focus[i - 1];
    if (delta >= half) continue;
    const t = (delta + half) / (2 * half);
    return focus[i - 1] + (focus[i] - focus[i - 1]) * t * t * (3 - 2 * t);
  }
  return focus[focus.length - 1];
}

// The last shot is a tighter crop than the still used when decoding fails.
// Project the measured flame centre using object-fit: cover, including the
// horizontal pan on tall displays and vertical crop on wide ones.
export function introLightBounds(width: number, height: number, poster: boolean) {
  const aspect = poster ? 1920 / 1046 : 16 / 9;
  const h = Math.max(height, width / aspect);
  const w = h * aspect;
  return {
    x: (width - w) * introFocus(durationMs) / 100 + w * (poster ? .288 : .431),
    y: (height - h) / 2 + h * (poster ? .489 : .398),
    size: h * (poster ? .71 : 1.04),
  };
}

// In Kazakh the verb comes after "your voice". Follow word cues, not a
// free-running animation, so pausing, audio buffering and seeking stay exact.
const beats = { ru: [1, 5], kk: [3, 4], en: [1, 5] };
export function introLight(language: Language, ms: number) {
  const words = timing.words[language][5];
  const [grow, read] = beats[language];
  const rise = (start: number, end: number) => {
    const t = Math.max(0, Math.min(1, (ms - start) / (end - start)));
    return t * t * (3 - 2 * t);
  };
  return .32 * rise(words[grow] - 120, words[grow] + 400)
    - .16 * rise(words[read] - 420, words[read])
    + .28 * rise(words[read], words[read + 1] + 120)
    + .56 * rise(words[words.length - 2] - 100, words[words.length - 1] + 160);
}

export function captionAt(language: Language, ms: number) {
  const words = timing.words[language];
  let scene = 0, start = 0;
  while (scene < words.length - 1 && ms >= boundaries[scene + 1]) {
    start += words[scene].length;
    scene++;
  }
  const row = words[scene];
  let local = -1;
  while (local + 1 < row.length && ms >= row[local + 1]) local++;
  return { scene, local, word: start + scene + local };
}
