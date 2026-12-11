/**
 * Which books a reader sees first, which wait on the «other ages» shelf and which stay hidden.
 *
 * - The reader's own band comes first (or the closest band that has books, if the language has
 *   none for this age). A family's own uploads and started books are always there too.
 * - The neighbouring bands are on a separate «other ages» shelf, each card labelled with its band.
 * - Books two or more bands away (12-14 and 10-11 for a 6-7 reader, 12-14 for an 8-9 reader, and
 *   back) wait behind «all ages»: a six-year-old should not meet a 900-word classic by default.
 *
 * Pure and tested (test/libraryContent.test.mjs); LibraryPage only sorts and renders.
 */
import { AGE_BANDS, bandForAge, readerAge, type AgeBand } from "./readingLevel";

export interface AgeEntry {
  band: AgeBand;
  /** Uploaded by the family or already started: stays on the reader's shelf whatever its band. */
  pinned: boolean;
  /** Teen reading kept for readers of 13 and older (legacy ageMin >= 13). */
  teen?: boolean;
}

export const HIDDEN_DISTANCE = 2;

export function arrangeByAge<T extends AgeEntry>(entries: T[], age: number, allAges: boolean) {
  const target = AGE_BANDS.indexOf(bandForAge(readerAge(age)));
  const distance = (band: AgeBand) => Math.abs(AGE_BANDS.indexOf(band) - target);
  const closest = Math.min(...entries.filter(entry => !entry.pinned).map(entry => distance(entry.band)));
  const own = entries.filter(entry => entry.pinned || distance(entry.band) === closest || (age >= 13 && entry.teen));
  const rest = entries.filter(entry => !own.includes(entry));
  const others = rest.filter(entry => allAges || distance(entry.band) < HIDDEN_DISTANCE)
    .sort((a, b) => distance(a.band) - distance(b.band) || AGE_BANDS.indexOf(a.band) - AGE_BANDS.indexOf(b.band));
  return { own, others, hidden: rest.length - others.length, distance };
}
