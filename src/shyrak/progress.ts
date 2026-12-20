/**
 * The HUD and the reward ledger use exactly the same thresholds.
 * Spending coins never reduces XP or unlocks an old bonus a second time.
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

export const LEVEL_BONUS_COINS = 10;
export interface LevelAward { fromLevel: number; level: number; totalWords: number; coins: number }

/** Existing readers start at their current level. A single save can cross
 * several levels. Bonus coins do not consume the daily word allowance. */
export function levelAward(profile: { totalWords?: number; levelRewardedThrough?: number }, totalWords: number): LevelAward | null {
  const paid = profile.levelRewardedThrough;
  const fromLevel = paid !== undefined && Number.isSafeInteger(paid) && paid >= 1
    ? paid : levelFor(xpFor(profile)).level;
  const level = levelFor(xpFor({ totalWords })).level;
  return level > fromLevel ? { fromLevel, level, totalWords, coins: (level - fromLevel) * LEVEL_BONUS_COINS } : null;
}

/** Warm light builds fastest over the first few pages. No reset on a new
 * day, no penalty for a misread word, no dependency on a spent coin. */
export function readingLight(words = 0) {
  if (!Number.isFinite(words) || words <= 0) return 0;
  return .42 * words / (words + 90) + .58 * words / (words + 3000);
}
