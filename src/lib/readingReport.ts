import { blankSkills, processes } from "./literacy";
import { analyzeWord, phoneticForm, PATTERN_TAGS, type PatternTag, type WordPhonetics } from "./phonetics";
import type { Book, Language, ReadingSession } from "./types";

export function reportDay(date: Date): string {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
}
export function dayBefore(today: Date, days: number) {
  const d = new Date(today); d.setDate(d.getDate()-days); return reportDay(d);
}

export function readingReport(sessions: ReadingSession[], from = "", until = "9999") {
  const inPeriod = (day: string) => day >= from && day <= until;
  const result = { skills: blankSkills(), oralConfirmed: 0, oralTotal: 0, words:0, ms:0, skipped:0, matched:0, practice:0, unclear:0, correct:0, questions:0, books:0, sessions:0, legacy:false, activeDays:new Set<string>() };
  for (const session of sessions) {
    const last = reportDay(new Date(session.updatedAt || session.startedAt));
    let recordedWords=0, recordedMs=0, active=false;
    for (const [day, log] of Object.entries(session.days || {})) {
      recordedWords += log.words || 0; recordedMs += log.ms || 0;
      if (!inPeriod(day)) continue;
      result.words += log.words || 0; result.ms += log.ms || 0; result.skipped += log.skipped || 0;
      result.oralConfirmed += log.oralConfirmed || 0; result.oralTotal += log.oralTotal || 0;
      result.matched += log.matched || 0; result.practice += log.practice || 0; result.unclear += log.unclear || 0;
      if (Object.values(log).some(v => v > 0)) { active=true; result.activeDays.add(day); }
    }
    const oldDay=session.legacyDay || last;
    const oldWords=Math.max(0,session.wordsRead-recordedWords), oldMs=Math.max(0,session.durationMs-recordedMs);
    if (inPeriod(oldDay) && (oldWords || oldMs)) {
      result.words+=oldWords; result.ms+=oldMs; result.legacy=true; result.activeDays.add(oldDay); active=true;
    }
    if (inPeriod(last) && session.completed) { result.books++; active=true; }
    if (session.quiz && inPeriod(session.quizDay || last)) {
      active = true;
      result.correct += session.quiz.correct;
      result.questions += session.quiz.total;
      for (const key of processes) {
        const row = session.quiz.skills?.[key];
        if (!row?.total) continue;
        result.skills[key].total += row.total;
        result.skills[key].correct += row.correct;
        result.skills[key].corrected += row.corrected || 0;
      }
    }
    if (active) result.sessions++;
  }
  return { ...result, accuracy: result.oralTotal ? Math.min(100, Math.round(100 * result.oralConfirmed / result.oralTotal)) : null, pace: result.ms > 3000 ? Math.round(result.words*60000/result.ms) : null };
}

// ───────────────────────── Phonetic breakdown ─────────────────────────
//
// Which sounds and letter patterns a reader finds hard, for the parent report.
//
// What the app really knows: the WORDS a child stumbled on. The reading engine keeps, per
// reading session, the words that took repeated attempts or were passed without credit
// (session.struggledWords: lower case, four letters or more, at most 30), and the profile
// banks how often each one was hard (profile.hardWords). There is no per-sound measurement.
// So the breakdown is a comparison of spellings: is a pattern (see phonetics.ts) more
// frequent among the hard words than among words of the same length in the books this child
// read? A pattern is reported only when that is clearly so; otherwise the report says that
// there is not enough data yet. Nothing here is invented.
//
// Acoustic verification will later score each letter of a word that was read. HardWord has an
// optional `letterScores` for it and PatternFinding an optional `acoustic` part, so that
// evidence joins the text evidence without a new data model.

/** The rules of evidence. A finding must pass all of them. */
export const PHONETIC_EVIDENCE = {
  /** Hard words older than this no longer describe how the child reads now. */
  windowDays: 90,
  /** Below this many hard words in a language nothing is concluded. */
  minHardWords: 8,
  /** A pattern needs at least this many different hard words. */
  minPatternWords: 3,
  /** …and to be at least this many times more frequent than expected from the books… */
  minLift: 1.3,
  /**
   * …with at most this probability of being that frequent by luck. Every pattern of a language
   * is checked, so the probability is multiplied by their number (Bonferroni): among readers
   * who stumble on words at random, fewer than one in twenty is shown any pattern at all.
   */
  maxChance: 0.05,
  /** The books read must give at least this many different words to compare with. */
  minBaselineWords: 40,
  /** A length group smaller than this is widened with the neighbouring lengths. */
  minGroupWords: 20,
  maxPatterns: 5,
  maxExamples: 5,
  maxRecentWords: 12,
} as const;

/** The reading engine records a hard word only from this length (useSpeechReader). */
const MIN_WORD_LENGTH = 4;

/** One word a reader stumbled on: the unit of evidence. */
export interface HardWord {
  /** Lower-case letters, as phoneticForm gives them. */
  word: string;
  language: Language;
  /** In how many readings it was hard. */
  count: number;
  /** When it was last hard, ms. */
  lastAt: number;
  /**
   * For acoustic verification, not written by anything yet: a score from 0 to 1 for each
   * letter of `word` (1 is read clearly), the same length as the word.
   */
  letterScores?: number[];
}

export interface AnalysedHardWord extends HardWord { phonetics: WordPhonetics }

export interface PatternFinding {
  tag: PatternTag;
  /**
   * Text evidence: `words` of the `of` hard words carry the pattern, where `expected` would by
   * chance, given words of the same length in the books read. `chance` is the probability of
   * `words` or more by luck, already multiplied by the number of patterns checked.
   */
  text: { words: number; of: number; expected: number; lift: number; chance: number };
  /** Acoustic evidence, once letter scores exist: the mean score of the letters that carry the pattern. */
  acoustic?: { score: number; letters: number };
  /** The reader's own hard words with this pattern, most often hard first. */
  examples: AnalysedHardWord[];
}

export interface PhoneticBreakdown {
  language: Language;
  /**
   * empty: no hard words. collecting: fewer than minHardWords. no-baseline: the books read
   * could not be compared with. no-pattern: nothing stands out. patterns: see findings.
   */
  status: "empty" | "collecting" | "no-baseline" | "no-pattern" | "patterns";
  /** Different hard words in this language within the window. */
  hardWords: number;
  findings: PatternFinding[];
  /** The latest hard words, newest first. */
  recent: AnalysedHardWord[];
}

const byWord = (a: HardWord, b: HardWord) => a.word < b.word ? -1 : a.word > b.word ? 1 : 0;
const newestFirst = (a: HardWord, b: HardWord) => b.lastAt - a.lastAt || b.count - a.count || byWord(a, b);
const oftenFirst = (a: HardWord, b: HardWord) => b.count - a.count || b.lastAt - a.lastAt || byWord(a, b);

/**
 * The words a reader stumbled on, from the saved reading sessions. `banked` is
 * profile.hardWords; it only raises a count, because it has neither language nor date.
 */
export function hardWordsOf(sessions: ReadingSession[], banked: Record<string, number> = {}): HardWord[] {
  const bank = new Map<string, number>();
  for (const [raw, times] of Object.entries(banked)) {
    const word = phoneticForm(raw);
    if (word && Number.isFinite(times)) bank.set(word, Math.max(bank.get(word) ?? 0, times));
  }
  const found = new Map<string, HardWord>();
  for (const session of sessions) {
    if (!Array.isArray(session.struggledWords)) continue;
    const at = session.updatedAt || session.startedAt || 0;
    const words = new Set(session.struggledWords.map(raw => typeof raw === "string" ? phoneticForm(raw) : ""));
    for (const word of words) {
      if (word.length < MIN_WORD_LENGTH) continue;
      const key = session.language + ":" + word;
      const entry = found.get(key);
      if (entry) { entry.count++; entry.lastAt = Math.max(entry.lastAt, at); }
      else found.set(key, { word, language: session.language, count: 1, lastAt: at });
    }
  }
  for (const entry of found.values()) entry.count = Math.max(entry.count, bank.get(entry.word) ?? 0);
  return [...found.values()].sort(newestFirst);
}

/** The pages a reader has been through in a session: a finished book whole, otherwise up to the bookmark. */
export function pagesRead(session: Pick<ReadingSession, "completed" | "currentPage">, book: Pick<Book, "pages">): string[] {
  return session.completed ? book.pages : book.pages.slice(0, Math.max(0, session.currentPage || 0) + 1);
}

type LengthGroup = "4-5" | "6-7" | "8-9" | "10+";
const LENGTH_GROUPS: LengthGroup[] = ["4-5", "6-7", "8-9", "10+"];
const lengthGroup = (word: string): LengthGroup => {
  const letters = word.replace(/-/g, "").length;
  return letters <= 5 ? "4-5" : letters <= 7 ? "6-7" : letters <= 9 ? "8-9" : "10+";
};

interface TagCounts { words: number; tagged: Partial<Record<PatternTag, number>> }

/** How often each pattern occurs among the different words of a text, by word length. */
export interface PatternBaseline {
  language: Language;
  /** Different words of four letters or more. */
  words: number;
  all: TagCounts;
  groups: Partial<Record<LengthGroup, TagCounts>>;
}

export function patternBaseline(pages: string[], language: Language): PatternBaseline {
  const seen = new Set<string>();
  const baseline: PatternBaseline = { language, words: 0, all: { words: 0, tagged: {} }, groups: {} };
  for (const page of pages) {
    for (const raw of page.split(/\s+/u)) {
      const word = phoneticForm(raw);
      if (word.length < MIN_WORD_LENGTH || seen.has(word)) continue;
      seen.add(word);
      const group = baseline.groups[lengthGroup(word)] ??= { words: 0, tagged: {} };
      baseline.words++; baseline.all.words++; group.words++;
      for (const tag of analyzeWord(word, language).tags) {
        baseline.all.tagged[tag] = (baseline.all.tagged[tag] ?? 0) + 1;
        group.tagged[tag] = (group.tagged[tag] ?? 0) + 1;
      }
    }
  }
  return baseline;
}

/**
 * The baseline for one reader and language: the pages they have been through in the window.
 * `books` holds the books that could be loaded, by id.
 */
export function readerBaseline(sessions: ReadingSession[], books: ReadonlyMap<string, Pick<Book, "pages"> | null | undefined>,
  language: Language, now = Date.now()): PatternBaseline | null {
  const since = now - PHONETIC_EVIDENCE.windowDays * 86400000;
  const pages = new Set<string>();
  for (const session of sessions) {
    const book = books.get(session.bookId);
    if (session.language !== language || !book || (session.updatedAt || 0) < since) continue;
    for (const page of pagesRead(session, book)) pages.add(page);
  }
  return pages.size ? patternBaseline([...pages], language) : null;
}

/**
 * The share of words with a pattern among baseline words as long as `word`: a longer word is
 * more likely to hold any given letter, so words are compared with words of their own length.
 * A length group too small to trust is widened with its neighbours. Long-word tags compare
 * with all lengths.
 */
function expectedShare(baseline: PatternBaseline, tag: PatternTag, word: string): number {
  let words = baseline.all.words, tagged = baseline.all.tagged[tag] ?? 0;
  if (!tag.endsWith("-long")) {
    const at = LENGTH_GROUPS.indexOf(lengthGroup(word));
    words = tagged = 0;
    for (let reach = 0; reach < LENGTH_GROUPS.length && words < PHONETIC_EVIDENCE.minGroupWords; reach++) {
      for (const index of reach ? [at - reach, at + reach] : [at]) {
        const group = baseline.groups[LENGTH_GROUPS[index]];
        if (group) { words += group.words; tagged += group.tagged[tag] ?? 0; }
      }
    }
  }
  // Half a word of doubt either way keeps a share off exactly 0 and 1.
  return (tagged + .5) / (words + 1);
}

/** The probability that at least `atLeast` of independent events with these probabilities happen. */
export function chanceOfAtLeast(atLeast: number, probabilities: number[]): number {
  let ways = [1];
  for (const p of probabilities) {
    const next = new Array<number>(ways.length + 1).fill(0);
    ways.forEach((value, hits) => { next[hits] += value * (1 - p); next[hits + 1] += value * p; });
    ways = next;
  }
  return Math.min(1, ways.slice(Math.max(0, atLeast)).reduce((sum, value) => sum + value, 0));
}

/**
 * The phonetic breakdown of one reader in one language.
 * `words` come from hardWordsOf, `baseline` from readerBaseline (null when no book could be read).
 */
export function phoneticBreakdown(words: HardWord[], baseline: PatternBaseline | null, language: Language, now = Date.now()): PhoneticBreakdown {
  const rules = PHONETIC_EVIDENCE;
  const since = now - rules.windowDays * 86400000;
  const hard: AnalysedHardWord[] = words
    .filter(entry => entry.language === language && entry.lastAt >= since)
    .map(entry => ({ ...entry, phonetics: analyzeWord(entry.word, language) }));
  const result: PhoneticBreakdown = {
    language, status: "empty", hardWords: hard.length, findings: [],
    recent: [...hard].sort(newestFirst).slice(0, rules.maxRecentWords),
  };
  if (!hard.length) return result;
  if (hard.length < rules.minHardWords) return { ...result, status: "collecting" };
  if (!baseline || baseline.language !== language || baseline.words < rules.minBaselineWords) return { ...result, status: "no-baseline" };

  const order: PatternTag[] = PATTERN_TAGS[language];
  for (const tag of order) {
    const carriers = hard.filter(entry => entry.phonetics.tags.includes(tag));
    if (carriers.length < rules.minPatternWords) continue;
    const shares = hard.map(entry => expectedShare(baseline, tag, entry.word));
    const expected = shares.reduce((sum, share) => sum + share, 0);
    const lift = carriers.length / expected;
    const chance = Math.min(1, chanceOfAtLeast(carriers.length, shares) * order.length);
    if (lift < rules.minLift || chance > rules.maxChance) continue;
    const finding: PatternFinding = {
      tag, text: { words: carriers.length, of: hard.length, expected, lift, chance },
      examples: [...carriers].sort(oftenFirst).slice(0, rules.maxExamples),
    };
    // The second evidence source, as soon as something records letter scores.
    const scores = carriers.flatMap(entry => entry.letterScores?.length === entry.word.length
      ? entry.phonetics.spans.filter(span => span.tag === tag).flatMap(span => entry.letterScores!.slice(span.start, span.end)) : []);
    if (scores.length) finding.acoustic = { score: scores.reduce((sum, score) => sum + score, 0) / scores.length, letters: scores.length };
    result.findings.push(finding);
  }
  // The least likely to be chance first.
  result.findings.sort((a, b) => a.text.chance - b.text.chance || b.text.words - a.text.words);
  result.findings.length = Math.min(result.findings.length, rules.maxPatterns);
  return { ...result, status: result.findings.length ? "patterns" : "no-pattern" };
}
