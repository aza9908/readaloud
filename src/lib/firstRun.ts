/**
 * firstRun.ts — the first minutes of a new reader, as pure state.
 *
 * Pilot feedback: after sign-up the child landed on a shelf with no greeting, did not know what
 * tiyn were for and had to pick a book alone, and many left there. Now a reader who has never
 * read meets Shyraq (who he is, what tiyn buy), and Shyraq opens the first book himself with
 * "Mission 1: read the first page". After the first page pays, a one-time bubble shows where
 * tiyn are spent.
 *
 * Per-profile state lives in localStorage (`bookser.firstRun.<profileId>`), so nothing in the
 * Firestore model or the rules changes. The coin numbers come from coins.ts; this module never
 * decides an award, it only predicts the one awardPage will give.
 *
 * Browser test fixtures turn the whole flow off with localStorage `bookser.onboarding = "off"`,
 * so their sign-up → profiles → library path stays as it was.
 *
 * Pure and covered by test/firstRun.test.mjs.
 */
import { awardForVerifiedWords } from "./coins";
import { AGE_BANDS, bandForAge, bandForBook } from "./readingLevel";
import type { Book, ChildProfile, Language } from "./types";

export type FirstRunStage = "mission" | "done";
export interface FirstRunState {
  stage: FirstRunStage;
  /** The book Shyraq opened for the mission, when there was one. */
  bookId?: string;
  /** The wallet bubble ("these are tiyn…") has been shown once. */
  wallet?: boolean;
}

type ReadStore = Pick<Storage, "getItem">;
type Store = Pick<Storage, "getItem" | "setItem">;

export const ONBOARDING_SWITCH = "bookser.onboarding";
export const firstRunKey = (profileId: string) => `bookser.firstRun.${profileId}`;

/** Off only when a test fixture (or a support engineer) says so. */
export function onboardingEnabled(store: ReadStore | null | undefined): boolean {
  try { return store?.getItem(ONBOARDING_SWITCH) !== "off"; } catch { return true; }
}

export function readFirstRun(store: ReadStore | null | undefined, profileId: string): FirstRunState | null {
  if (!profileId) return null;
  try {
    const saved = JSON.parse(store?.getItem(firstRunKey(profileId)) || "null");
    if (saved && (saved.stage === "mission" || saved.stage === "done")) {
      return {
        stage: saved.stage,
        ...(typeof saved.bookId === "string" && saved.bookId ? { bookId: saved.bookId } : {}),
        ...(saved.wallet === true ? { wallet: true } : {}),
      };
    }
  } catch { /* A broken value reads as no state. */ }
  return null;
}

export function writeFirstRun(store: Store | null | undefined, profileId: string, state: FirstRunState) {
  try { store?.setItem(firstRunKey(profileId), JSON.stringify(state)); } catch { /* This visit still works. */ }
}

/**
 * The intro is for a reader who has never read a word and has no first-run state yet.
 * Readers who already read (every profile from before this feature) never see it.
 */
export function needsFirstRun(
  profile: Pick<ChildProfile, "totalWords" | "booksCompleted">,
  state: FirstRunState | null,
  enabled = true,
): boolean {
  return enabled && !state && !((profile.totalWords ?? 0) > 0) && !((profile.booksCompleted ?? 0) > 0);
}

export const beginMission = (bookId?: string | null): FirstRunState => ({ stage: "mission", ...(bookId ? { bookId } : {}) });
export const missionActive = (state: FirstRunState | null) => state?.stage === "mission";
export function completeMission(state: FirstRunState | null): FirstRunState {
  return { ...(state ?? {}), stage: "done" };
}

/**
 * The first book: in the reader's language, at the band for their age (the nearest band when
 * there is none, an easier one before a harder one), then the shortest first page, so the
 * first mission is a quick win. Reference texts are never a first book.
 */
export function pickFirstBook<T extends Pick<Book, "id" | "pages" | "language" | "readingCategory"> & { band?: Book["band"]; totalWords?: number }>(
  books: T[], age: number, language: Language,
): T | null {
  const target = AGE_BANDS.indexOf(bandForAge(Math.min(Math.max(age, 4), 12)));
  const words = (text = "") => text.split(/\s+/u).filter(Boolean).length;
  const ranked = books
    .filter(book => book.language === language && book.readingCategory !== "reference" && book.pages.some(page => page.trim()))
    .map(book => {
      const offset = AGE_BANDS.indexOf(bandForBook(book)) - target;
      // 0 for the right band, then one band easier, one band harder, two easier…
      const distance = offset === 0 ? 0 : offset < 0 ? -offset * 2 - 1 : offset * 2;
      return { book, distance, first: words(book.pages[0]), total: book.totalWords ?? words(book.pages.join(" ")) };
    })
    .sort((a, b) => a.distance - b.distance || a.first - b.first || a.total - b.total || a.book.id.localeCompare(b.book.id));
  return ranked[0]?.book ?? null;
}

/** YYYY-MM-DD in local time, the day format the profile's coinsTodayDay uses. */
export function localDay(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function earnedToday(profile: Pick<ChildProfile, "coinsToday" | "coinsTodayDay">, today: string): number {
  return profile.coinsTodayDay === today ? profile.coinsToday ?? 0 : 0;
}

/**
 * What the first page pays when every word on it is read: the same calculation awardPage runs
 * in its transaction (awardForVerifiedWords), so the mission chip promises exactly the award.
 */
export function missionReward(spokenWords: number, earnedSoFar = 0, wordValue = 1): number {
  const all = Array.from({ length: Math.max(0, Math.floor(spokenWords)) }, (_, index) => index);
  return awardForVerifiedWords(all, [], earnedSoFar, wordValue).coins;
}

/**
 * The wallet bubble appears once, for a reader who went through the first run: after the
 * mission's page, or after their very first coins if they skipped the mission.
 */
export function shouldShowWallet(state: FirstRunState | null, coinsBefore: number, missionJustDone: boolean): boolean {
  if (!state || state.wallet) return false;
  return missionJustDone || coinsBefore <= 0;
}

export function markWalletShown(state: FirstRunState | null): FirstRunState {
  return { ...(state ?? { stage: "done" as const }), wallet: true };
}

/** Index of the shelf card that carries "Continue the mission": the mission's book, else the first. */
export function missionCardIndex(bookIds: string[], state: FirstRunState | null): number {
  if (!missionActive(state) || bookIds.length === 0) return -1;
  const own = state?.bookId ? bookIds.indexOf(state.bookId) : -1;
  return own >= 0 ? own : 0;
}

// ───────────── Idle Shyraq on the library and profile screens ─────────────

/** Quiet time before Shyraq speaks up by himself. */
export const IDLE_DELAY_MS = 9000;

/** He speaks only into silence: never over another sound, a dialog or a hidden tab. */
export function idleMaySpeak(now: { spokenThisVisit: boolean; playing: boolean; dialogOpen: boolean; hidden: boolean }): boolean {
  return !now.spokenThisVisit && !now.playing && !now.dialogOpen && !now.hidden;
}

/** The warm-up explanation is said aloud once per browser session, not before every book. */
export const WARMUP_EXPLAINED = "bookser.warmup.explained";
export function takeOncePerSession(store: Store | null | undefined, key: string): boolean {
  try {
    if (!store || store.getItem(key)) return false;
    store.setItem(key, "1");
    return true;
  } catch { return true; }
}

/** True the first time in this browser session; storage that cannot be used counts as first. */
export function explainWarmupOnce(): boolean {
  try { return takeOncePerSession(sessionStorage, WARMUP_EXPLAINED); } catch { return true; }
}
