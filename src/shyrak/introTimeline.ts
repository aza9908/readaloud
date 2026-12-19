import type { Language } from "@/lib/types";
import timing from "./introTiming.json";

export const boundaries = timing.boundaries;
export const durationMs = boundaries[boundaries.length - 1];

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
