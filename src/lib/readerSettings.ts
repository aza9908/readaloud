/**
 * readerSettings.ts — how the reading page looks for a child, per profile on this device.
 *
 * Type size: the youngest readers get bigger letters by default (philologist review, 2026-12-09:
 * «для самых маленьких шрифт другой, крупнее»). The child's own choice (A− / A+) is kept per
 * age band, so a big picture-book size never spills into a 12-14 classic.
 * Syllables (owner, 2026-12-11): long words are shown split by hyphens («при-бе-жа-ла») for a child
 * of 6–7; a parent can turn it on or off for each child in the dashboard. Display only: the word
 * element, its index and its text stay what the reading engine matches.
 *
 * Bands changed on 2026-12-11 (6-7, 8-9, 10-11, 12-14). A size chosen for an old band still counts:
 * 4-5 for 6-7, 10-12 for 10-11 and 12-14.
 */
import { bandForAge, readerAge, type AgeBand } from "./readingLevel";

export const TYPE_MIN = 16;
export const TYPE_MAX = 36;
/** Default reading size in px by band: the youngest band larger than the older bands. */
export const BAND_TYPE_SIZE: Record<AgeBand, number> = { "6-7": 26, "8-9": 20, "10-11": 20, "12-14": 20 };
/** The band key a size was saved under before 2026-12-11, read when the new band has none. */
const OLD_TYPE_BAND: Partial<Record<AgeBand, string>> = { "6-7": "4-5", "10-11": "10-12", "12-14": "10-12" };

type Store = Pick<Storage, "getItem" | "setItem">;
const typeKey = (profileId: string, band: string) => `bookser.type.${profileId}.${band}`;
const legacyTypeKey = (profileId: string) => "bookser.type." + profileId;
const syllableKey = (profileId: string) => "bookser.syllables." + profileId;

const valid = (size: number) => Number.isInteger(size) && size >= TYPE_MIN && size <= TYPE_MAX && size % 2 === 0;

/** The size the child chose for this band, else the band default (the old single setting still counts for 8+). */
export function readerTypeSize(store: Store | undefined, profileId: string, band: AgeBand): number {
  try {
    const saved = Number(store?.getItem(typeKey(profileId, band)));
    if (valid(saved)) return saved;
    const old = OLD_TYPE_BAND[band];
    const before = old ? Number(store?.getItem(typeKey(profileId, old))) : NaN;
    if (valid(before)) return before;
    if (band !== "6-7") {
      const legacy = Number(store?.getItem(legacyTypeKey(profileId)));
      if (valid(legacy)) return legacy;
    }
  } catch { /* Device storage is optional. */ }
  return BAND_TYPE_SIZE[band];
}

export function saveReaderTypeSize(store: Store | undefined, profileId: string, band: AgeBand, size: number): number {
  const next = Math.min(TYPE_MAX, Math.max(TYPE_MIN, Math.round(size / 2) * 2));
  try { store?.setItem(typeKey(profileId, band), String(next)); } catch { /* Session-only preference. */ }
  return next;
}

/** The parent's own choice for this child: "on", "off", or null when they never changed it. */
export function syllableChoice(store: Store | undefined, profileId: string): "on" | "off" | null {
  try {
    const saved = store?.getItem(syllableKey(profileId));
    return saved === "on" || saved === "off" ? saved : null;
  } catch { return null; }
}

/** Hyphenated syllables are on by default for a child of 6–7 and off for older children. */
export function syllablesDefault(age: number | undefined): boolean {
  return bandForAge(readerAge(age)) === "6-7";
}

/** Whether this child's reader splits long words into syllables: the parent's choice, else the age default. */
export function syllablesEnabled(store: Store | undefined, profileId: string, age?: number): boolean {
  const choice = syllableChoice(store, profileId);
  return choice ? choice === "on" : syllablesDefault(age);
}

export function setSyllablesEnabled(store: Store | undefined, profileId: string, on: boolean): void {
  try { store?.setItem(syllableKey(profileId), on ? "on" : "off"); } catch { /* Session-only preference. */ }
}
