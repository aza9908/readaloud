/**
 * Presentational progress for the campfire HUD: level, rank and the XP bar. Pure and tested
 * (test/shyrakProgress.test.mjs). XP comes from the words a child has read aloud (`totalWords`, one XP
 * per five words): it only grows, never drops when coins are spent, and is not a currency, so coins
 * stay awarded only in firestore.ts / coins.ts.
 */
export interface LevelInfo { level: number; rank: number; xp: number; from: number; to: number }

/** XP needed to finish level n (1-based): 30, 50, 70, 90, … — a short first step, then steady. */
export const levelSpan = (level: number) => 30 + 20 * (level - 1);

export function levelFor(earned: number): LevelInfo {
  const xp = Math.max(0, Math.floor(Number.isFinite(earned) ? earned : 0));
  let level = 1, from = 0;
  while (level < 99 && xp >= from + levelSpan(level)) { from += levelSpan(level); level++; }
  return { level, rank: rankFor(level), xp, from, to: from + levelSpan(level) };
}

/** Five ranks: Искра 1–2, Огонёк 3–4, Костёр 5–7, Пламя 8–11, Солнце 12+. */
export function rankFor(level: number) {
  return level >= 12 ? 4 : level >= 8 ? 3 : level >= 5 ? 2 : level >= 3 ? 1 : 0;
}

export const WORDS_PER_XP = 5;
export function xpFor(profile: { totalWords?: number }) {
  return Math.floor(Math.max(0, profile.totalWords ?? 0) / WORDS_PER_XP);
}

/** Warm light builds fastest over the first few pages. No reset on a new
 * day, no penalty for a misread word, no dependency on a spent coin. */
export function readingLight(words = 0) {
  if (!Number.isFinite(words) || words <= 0) return 0;
  return .42 * words / (words + 90) + .58 * words / (words + 3000);
}
