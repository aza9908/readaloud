/**
 * readerSettings.ts — how the reading page looks for a child, per profile on this device.
 *
 * Type size: the youngest readers get bigger letters by default (philologist review, 2026-12-09:
 * «для самых маленьких шрифт другой, крупнее»). The child's own choice (A− / A+) is kept per
 * age band, so a big picture-book size never spills into a 10-12 classic.
 * Syllables: long words in 4-5 and 6-7 books are shown in syllables unless a parent turns it off
 * in the dashboard.
 */
import type { AgeBand } from "./readingLevel";

export const TYPE_MIN = 16;
export const TYPE_MAX = 36;
/** Default reading size in px by band: 4-5 large, 6-7 a bit larger than the older bands. */
export const BAND_TYPE_SIZE: Record<AgeBand, number> = { "4-5": 30, "6-7": 24, "8-9": 20, "10-12": 20 };

type Store = Pick<Storage, "getItem" | "setItem">;
const typeKey = (profileId: string, band: AgeBand) => `bookser.type.${profileId}.${band}`;
const legacyTypeKey = (profileId: string) => "bookser.type." + profileId;
const syllableKey = (profileId: string) => "bookser.syllables." + profileId;

const valid = (size: number) => Number.isInteger(size) && size >= TYPE_MIN && size <= TYPE_MAX && size % 2 === 0;

/** The size the child chose for this band, else the band default (the old single setting still counts for 8+). */
export function readerTypeSize(store: Store | undefined, profileId: string, band: AgeBand): number {
  try {
    const saved = Number(store?.getItem(typeKey(profileId, band)));
    if (valid(saved)) return saved;
    if (band === "8-9" || band === "10-12") {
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

/** Syllables are on unless a parent switched them off for this child. */
export function syllablesEnabled(store: Store | undefined, profileId: string): boolean {
  try { return store?.getItem(syllableKey(profileId)) !== "off"; } catch { return true; }
}

export function setSyllablesEnabled(store: Store | undefined, profileId: string, on: boolean): void {
  try { store?.setItem(syllableKey(profileId), on ? "on" : "off"); } catch { /* Session-only preference. */ }
}
