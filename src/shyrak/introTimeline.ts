import type { Language } from "@/lib/types";
import timing from "./introTiming.json";

export const boundaries = timing.boundaries;
export const durationMs = boundaries[boundaries.length - 1];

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
