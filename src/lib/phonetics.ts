/**
 * phonetics.ts — what makes a written word hard to read aloud, in Russian, Kazakh and English.
 *
 * For a word it returns its syllables and the reading difficulties it contains: tags, each
 * with the letters that carry it. This is TEXT analysis. It describes how a word is spelled;
 * it does not measure how a child pronounced it. The parent report (readingReport.ts)
 * compares these tags between the words a child stumbled on and the books the child read.
 *
 * The rules are deliberately few and each one is written next to its code. No dictionary:
 * Russian stress is not guessed, and English follows spelling, so a rare irregular word can
 * be split or tagged imperfectly. Pure and deterministic.
 */
import type { Language } from "./types";
// Russian uses the school open-syllable rule that already lives in trickyWords.ts.
import { syllables as schoolSyllables } from "./trickyWords";

export type RussianTag = "ru-cluster2" | "ru-cluster3" | "ru-sign" | "ru-yo" | "ru-j" | "ru-iotated"
  | "ru-hissing" | "ru-rl" | "ru-long";
export type KazakhTag = "kk-ә" | "kk-ғ" | "kk-қ" | "kk-ң" | "kk-ө" | "kk-ұ" | "kk-ү" | "kk-һ" | "kk-і"
  | "kk-mixed" | "kk-long";
export type EnglishTag = "en-digraph" | "en-team" | "en-silent-e" | "en-r" | "en-silent" | "en-cluster";
export type PatternTag = RussianTag | KazakhTag | EnglishTag;

/** Every tag of a language, in the order they are listed in the report. */
export const PATTERN_TAGS: { ru: RussianTag[]; kk: KazakhTag[]; en: EnglishTag[] } = {
  ru: ["ru-cluster3", "ru-cluster2", "ru-hissing", "ru-sign", "ru-iotated", "ru-yo", "ru-j", "ru-rl", "ru-long"],
  kk: ["kk-ә", "kk-ө", "kk-ұ", "kk-ү", "kk-і", "kk-қ", "kk-ғ", "kk-ң", "kk-һ", "kk-mixed", "kk-long"],
  en: ["en-digraph", "en-team", "en-silent-e", "en-r", "en-silent", "en-cluster"],
};

/** A word counts as long from this many syllables (Russian and Kazakh). */
export const LONG_WORD_SYLLABLES = 4;

/**
 * Kazakh vowel harmony: each back ("hard") vowel has a front ("soft") partner. A native word
 * keeps to one row, so a word that mixes them (кітап, мұғалім) is harder to read, and the
 * partner of a letter is what a child tends to say instead of it.
 */
export const KAZAKH_HARMONY_PAIRS: [back: string, front: string][] = [["а", "ә"], ["о", "ө"], ["ұ", "ү"], ["ы", "і"]];

/** Letters [start, end) of the analysed word that carry a difficulty. */
export interface PatternSpan { tag: PatternTag; start: number; end: number }

export interface WordPhonetics {
  /** Lower-case letters (hyphens kept); span offsets and syllables refer to this form. */
  word: string;
  language: Language;
  /** Joined back together they give `word`. */
  syllables: string[];
  /** Where each difficulty sits, by position. A long word has the tag but no span. */
  spans: PatternSpan[];
  /** The distinct tags, in PATTERN_TAGS order. */
  tags: PatternTag[];
}

/** The form that is analysed: lower-case letters, inner hyphens kept ("«Жили-были»," → "жили-были"). */
export function phoneticForm(raw: string): string {
  return raw.normalize("NFC").toLowerCase().replace(/[‐‑]/gu, "-").replace(/[^\p{L}-]+/gu, "").replace(/^-+|-+$/g, "").replace(/-{2,}/g, "-");
}

// ───────────────────────── Syllables ─────────────────────────

const RU_VOWELS = "аеёиоуыэюя";
// у is a vowel after a consonant (о-қу) and a consonant after a vowel (тау): see kazakhVowels.
const KK_VOWELS = "аәеёиоөұүыіэюя";
const SIGNS = "ьъ";

/**
 * Russian: the school rule from trickyWords.ts (open syllables: по-слы-шал-ся, кор-зин-ка),
 * plus one correction: й between two vowels opens the next syllable (ра-йон), it stays with
 * the syllable before only when a consonant follows (май-ка).
 */
function russianSyllables(word: string): string[] {
  const parts = schoolSyllables(word, "ru");
  for (let i = 0; i + 1 < parts.length; i++) {
    if (parts[i].length > 1 && parts[i].endsWith("й") && RU_VOWELS.includes(parts[i + 1][0])) {
      parts[i] = parts[i].slice(0, -1);
      parts[i + 1] = "й" + parts[i + 1];
    }
  }
  return parts;
}

/** Which letters of a Kazakh word are syllable vowels. */
function kazakhVowels(letters: string[]): boolean[] {
  const vowel: boolean[] = [];
  letters.forEach((ch, i) => {
    if (ch !== "у") { vowel.push(KK_VOWELS.includes(ch)); return; }
    // у: a consonant after a vowel (тау, а-уыл) and at the start of a word before a vowel
    // (уа-қыт); a vowel after a consonant (о-қу, су-ық).
    const next = letters[i + 1];
    vowel.push(i === 0 ? !(next && KK_VOWELS.includes(next)) : !vowel[i - 1]);
  });
  return vowel;
}

/**
 * Kazakh: one vowel per syllable, and a syllable inside a word starts with exactly one
 * consonant when there is one. So of the consonants between two vowels only the last opens
 * the next syllable (а-та, ал-ма, бүр-кіт, қорқ-ты, жұрт-қа), which gives the six Kazakh
 * syllable shapes V, VC, CV, CVC, VCC, CVCC. ь and ъ stay with the letter before them.
 */
function kazakhSyllables(word: string): string[] {
  const letters = [...word];
  const vowel = kazakhVowels(letters);
  const nuclei = letters.map((_, i) => i).filter(i => vowel[i]);
  if (nuclei.length < 2) return [word];
  const parts: string[] = [];
  let start = 0;
  for (let k = 0; k + 1 < nuclei.length; k++) {
    let cut = nuclei[k + 1];
    for (let i = cut - 1; i > nuclei[k]; i--) {
      if (!SIGNS.includes(letters[i])) { cut = i; break; }
    }
    parts.push(letters.slice(start, cut).join(""));
    start = cut;
  }
  parts.push(letters.slice(start).join(""));
  return parts;
}

const EN_VOWEL_LETTERS = "aeiou";
// Two (or three) letters read as one consonant sound, so they are never split apart.
const EN_UNITS = ["tch", "dg", "th", "sh", "ch", "ph", "wh", "ck", "ng", "qu"];
// These close the syllable on their left (rock-et, long-er); any other single sound opens the next one.
const EN_CLOSING = ["ck", "ng", "tch", "dg", "x"];
const EN_ONSETS = new Set(["bl", "br", "cl", "cr", "dr", "fl", "fr", "gl", "gr", "pl", "pr", "sc", "sk", "sl", "sm",
  "sn", "sp", "st", "sw", "tr", "tw", "thr", "shr", "scr", "spl", "spr", "str"]);
// Vowel pairs that belong to two syllables (li-on, vid-e-o, u-su-al, fly-ing).
const EN_HIATUS = new Set(["ia", "io", "iu", "eo", "ua", "uo", "yi", "yo", "ya"]);
// ea is one sound (read, bear) except in these words, where the letters meet across two syllables.
const EN_EA_APART = /^(?:idea|area|creat|react|theat)/;
// Frequent children's words whose spelling hides the syllables.
const EN_IRREGULAR: Record<string, string[]> = {
  every: ["ev", "ery"], everyone: ["ev", "ery", "one"], everything: ["ev", "ery", "thing"],
  everywhere: ["ev", "ery", "where"], everybody: ["ev", "ery", "bod", "y"], evening: ["eve", "ning"],
  something: ["some", "thing"], sometimes: ["some", "times"], somewhere: ["some", "where"],
  someone: ["some", "one"], somebody: ["some", "bod", "y"], anything: ["an", "y", "thing"],
  homework: ["home", "work"], people: ["peo", "ple"], hundred: ["hun", "dred"], quiet: ["qui", "et"],
  science: ["sci", "ence"], poem: ["po", "em"],
};

function englishUnits(text: string): string[] {
  const units: string[] = [];
  for (let i = 0; i < text.length;) {
    const unit = EN_UNITS.find(u => text.startsWith(u, i)) ?? (text[i] === text[i + 1] ? text.slice(i, i + 2) : text[i]);
    units.push(unit);
    i += unit.length;
  }
  return units;
}

/** Which letters of an English word sound as vowels, and which final e's are silent. */
function englishVowels(word: string): boolean[] {
  const n = word.length;
  const letterVowel = (i: number) => i >= 0 && i < n && EN_VOWEL_LETTERS.includes(word[i]);
  const vowel = [...word].map((ch, i) => {
    // qu and gu before a vowel are consonants (queen, guess).
    if (ch === "u" && i > 0 && "qg".includes(word[i - 1]) && (letterVowel(i + 1) || word[i + 1] === "y")) return false;
    // y is a consonant at the start of a word (you) and between two vowels (be-yond).
    if (ch === "y") return i > 0 && !(letterVowel(i - 1) && letterVowel(i + 1));
    return EN_VOWEL_LETTERS.includes(ch);
  });
  const sounded = (until: number) => vowel.slice(0, until).some(Boolean);
  // A silent e: after a consonant, when the word has an earlier vowel sound. Not the e of a
  // consonant + le ending, where l makes a syllable of its own (lit-tle).
  const silence = (e: number) => {
    if (e < 2 || word[e] !== "e" || vowel[e - 1] || !sounded(e - 1)) return;
    if (/[bcdfgkpstz]l$/.test(word.slice(0, e))) return;
    vowel[e] = false;
  };
  if (word.endsWith("e")) silence(n - 1);
  // caves, smiled: the e stays silent before -s and -d, unless the ending is a syllable
  // (sen-ten-ces, wish-es, count-ed).
  else if (word.endsWith("es") && !/(?:[sxzcg]|ch|sh)es$/.test(word)) silence(n - 2);
  else if (word.endsWith("ed") && !/[td]ed$/.test(word)) silence(n - 2);
  // lovely, careful, homeless, movement.
  const suffix = /e(?:ly|ful|less|ment)$/.exec(word);
  if (suffix) silence(suffix.index);
  return vowel;
}

/**
 * English, by spelling:
 *  1. Each run of vowel letters is one syllable (ea, ee, oa, ai, ou, oo…), except the pairs
 *     in EN_HIATUS and -iest (hap-pi-est). ti, si, ci, xi + vowel stay one (sta-tion).
 *     The endings -ing, -ed after t or d, and -es after a hissing sound are syllables.
 *  2. Silent e makes no syllable (see englishVowels); consonant + le does (tur-tle).
 *  3. One consonant sound between vowels opens the next syllable (ti-ger, o-ther), except
 *     ck, ng, tch, dg, x, which close the left one (rock-et). Two sounds split in the middle
 *     (gar-den, hap-py); three or more keep a possible word start together (chil-dren, pump-kin).
 *  4. A few frequent irregular words are listed in EN_IRREGULAR.
 * Good for showing a word in parts; it is not a hyphenation dictionary.
 */
function englishSyllables(word: string): string[] {
  if (EN_IRREGULAR[word]) return [...EN_IRREGULAR[word]];
  // -ing is its own syllable: read-ing, go-ing, fly-ing; a doubled consonant splits (run-ning).
  if (word.length > 4 && word.endsWith("ing")) {
    const stem = word.slice(0, -3);
    if (englishVowels(stem).some(Boolean)) {
      const last = stem[stem.length - 1];
      const doubled = stem.length > 2 && last === stem[stem.length - 2] && !EN_VOWEL_LETTERS.includes(last);
      return doubled ? [...englishSyllables(stem.slice(0, -1)), last + "ing"] : [...englishSyllables(stem), "ing"];
    }
  }
  // So are -ed after t or d and -es after a hissing sound: count-ed, teach-es.
  const ending = /[td]ed$|(?:ch|sh|x|ss|zz)es$/.test(word) ? word.slice(0, -2) : "";
  if (ending && englishVowels(ending).some(Boolean)) return [...englishSyllables(ending), word.slice(-2)];
  const vowel = englishVowels(word);
  // Syllable nuclei as [start, end) runs of sounded vowels, cut at hiatus pairs.
  const nuclei: [number, number][] = [];
  for (let i = 0; i < word.length; i++) {
    if (!vowel[i]) continue;
    const pair = word.slice(i - 1, i + 1);
    const apart = EN_HIATUS.has(pair) && !(pair[0] === "i" && /[tscx]/.test(word[i - 2] ?? ""))
      || (pair === "ea" && EN_EA_APART.test(word)) || (pair === "ie" && word.endsWith("iest"));
    if (i > 0 && vowel[i - 1] && !apart) nuclei[nuclei.length - 1][1] = i + 1;
    else nuclei.push([i, i + 1]);
  }
  if (nuclei.length < 2) return [word];
  const parts: string[] = [];
  let start = 0;
  for (let k = 0; k + 1 < nuclei.length; k++) {
    const from = nuclei[k][1], to = nuclei[k + 1][0];
    const between = word.slice(from, to);
    const silentE = between.lastIndexOf("e");
    let cut: number;
    if (silentE >= 0) cut = from + silentE + 1;                                  // love-ly, care-ful
    else if (word[to] === "e" && word[to - 1] === "l" && to - from >= 2 && /^l(?:e|es|ed)$/.test(word.slice(to - 1))) cut = to - 2; // tur-tle, tan-gled
    else {
      const units = englishUnits(between);
      if (units.length === 0) cut = to;
      else if (units.length === 1) cut = units[0].length === 2 && units[0][0] === units[0][1] ? from + 1   // hap-py
        : EN_CLOSING.includes(units[0]) ? to : from;
      else if (units.length === 2) cut = from === 1 && word[0] === "a" && EN_ONSETS.has(between) ? from    // a-sleep
        : from + units[0].length;
      else {
        let keep = 1;
        for (const size of [3, 2]) if (EN_ONSETS.has(units.slice(-size).join("")) && size < units.length) { keep = size; break; }
        cut = to - units.slice(-keep).join("").length;
      }
    }
    parts.push(word.slice(start, cut));
    start = cut;
  }
  parts.push(word.slice(start));
  return parts.filter(Boolean);
}

const SPLITTERS: Record<Language, (word: string) => string[]> = { ru: russianSyllables, kk: kazakhSyllables, en: englishSyllables };

/** Hyphenated words are analysed part by part ("жили-были"). */
function hyphenParts(word: string): { text: string; start: number }[] {
  const parts: { text: string; start: number }[] = [];
  let start = 0;
  for (const text of word.split("-")) {
    if (text) parts.push({ text, start });
    start += text.length + 1;
  }
  return parts;
}

/**
 * The word in syllables for reading practice: "послышался" → по-слы-шал-ся, "бүркітші" →
 * бүр-кіт-ші, "garden" → gar-den. A hyphen stays at the end of the syllable before it.
 */
export function syllables(raw: string, language: Language): string[] {
  const word = phoneticForm(raw);
  const parts = hyphenParts(word);
  const split = parts.flatMap(({ text }, i) => {
    const pieces = SPLITTERS[language](text);
    if (i + 1 < parts.length) pieces[pieces.length - 1] += "-";
    return pieces;
  });
  return joinVowelless(split);
}

/**
 * A vowel-less part after a hyphen (the old Russian particle «-с» in «позвольте-с») is no syllable
 * of its own: it joins the syllable before it.
 */
function joinVowelless(split: string[]): string[] {
  return split.reduce<string[]>((out, piece) => {
    if (out.length && out[out.length - 1].endsWith("-") && !/[аеёиоуыэюяәөұүіaeiouy]/iu.test(piece)) out[out.length - 1] += piece;
    else out.push(piece);
    return out;
  }, []);
}

// ───────────────────────── Difficulty tags ─────────────────────────

type Found = [tag: PatternTag, start: number, end: number];

function each(text: string, pattern: RegExp, tag: PatternTag, found: Found[], width?: number) {
  for (const match of text.matchAll(pattern)) found.push([tag, match.index!, match.index! + (width ?? match[0].length)]);
}

function russianTags(text: string, found: Found[]) {
  // Consonants in a row; ь and ъ between them do not break the row (боль-шой: льш).
  // Exactly two is one tag, three or more another, so a word is not counted twice for one row.
  for (const { index, 0: run } of text.matchAll(/[бвгджзйклмнпрстфхцчшщ](?:[ьъ]?[бвгджзйклмнпрстфхцчшщ])+/g)) {
    const consonants = run.replace(/[ьъ]/g, "").length;
    found.push([consonants >= 3 ? "ru-cluster3" : "ru-cluster2", index!, index! + run.length]);
  }
  each(text, /[ьъ]/g, "ru-sign", found);
  each(text, /ё/g, "ru-yo", found);
  each(text, /й/g, "ru-j", found);
  // я ю е ё after a vowel or a sign stand for two sounds: й + vowel (мо-я, дру-зья).
  for (const match of text.matchAll(/[аеёиоуыэюяьъ](?=[яюеё])/g)) found.push(["ru-iotated", match.index! + 1, match.index! + 2]);
  each(text, /[жшщчц]/g, "ru-hissing", found);
  each(text, /[рл]/g, "ru-rl", found);
}

function kazakhTags(text: string, found: Found[]) {
  for (const match of text.matchAll(/[әғқңөұүһі]/g)) found.push([("kk-" + match[0]) as KazakhTag, match.index!, match.index! + 1]);
  // Back and front vowels in one word. и, у, ю, я adapt to either row, so they do not count.
  const back = new RegExp(`[${KAZAKH_HARMONY_PAIRS.map(pair => pair[0]).join("")}]`);
  if (back.test(text)) each(text, new RegExp(`[${KAZAKH_HARMONY_PAIRS.map(pair => pair[1]).join("")}е]`, "g"), "kk-mixed", found);
}

function englishTags(text: string, found: Found[]) {
  const vowelLetter = (i: number) => i >= 0 && i < text.length && (EN_VOWEL_LETTERS.includes(text[i]) || (text[i] === "y" && i > 0));
  // Two letters, one consonant sound. ng is not one in a final -nge (orange).
  each(text, /th|sh|ch|ph|wh|ck|ng(?!e[sd]?$)/g, "en-digraph", found);
  // Two vowel letters, one sound.
  for (const match of text.matchAll(/ea|ee|oa|ai|ou|ow|oo/g)) {
    if (match[0] === "ea" && (EN_EA_APART.test(text) || text.startsWith("ocean"))) continue;
    found.push(["en-team", match.index!, match.index! + 2]);
  }
  // A final e that is not read: after a consonant, in a word with another vowel (cake, little).
  const last = text.length - 1;
  if (last >= 2 && text[last] === "e" && !vowelLetter(last - 1) && [...text.slice(0, last - 1)].some((_, i) => vowelLetter(i))) {
    found.push(["en-silent-e", last, last + 1]);
  }
  // A vowel coloured by r: before a consonant, at the end, or before a final silent e (bird, star, more).
  each(text, /[aeiou]r(?=[^aeiouyr]|$|e$)/g, "en-r", found, 2);
  // Letters that are written and not read: kn-, wr-, final -mb, gh after a vowel (not laugh, where gh is f).
  each(text, /^kn|^wr|mb(?=$|s$|ed$|ing$)/g, "en-silent", found);
  if (!/^(?:laugh|cough|enough|rough|tough)/.test(text)) {
    for (const match of text.matchAll(/gh/g)) if (vowelLetter(match.index! - 1)) found.push(["en-silent", match.index!, match.index! + 2]);
  }
  // Two or more consonant sounds together at the start or at the end of the word (stream, soft).
  const first = [...text].findIndex((_, i) => vowelLetter(i));
  if (first < 0) return;
  // Silent pairs count as the one sound that is read (kn → n, final mb → m, gh after a vowel → nothing).
  if (englishUnits(text.slice(0, first).replace(/^(?:kn|wr|gh)/, "n")).length >= 2) found.push(["en-cluster", 0, first]);
  // The end, without a silent e or a plural s; consonant + le is a syllable, not a cluster.
  let end = text.length;
  if (/[^aeiouy]le[sd]?$/.test(text)) return;
  if (found.some(([tag]) => tag === "en-silent-e")) end--;
  else if (/[^aeiouys]s$/.test(text)) end--;
  let coda = end;
  while (coda > 0 && !vowelLetter(coda - 1)) coda--;
  if (coda === 0 || coda === end) return;
  // r and w right after the vowel belong to it (bird, down); l is silent in could, walk, half, calm.
  let from = coda;
  if ("rw".includes(text[from])) from++;
  else if (text[from] === "l" && /(?:oul|al)$/.test(text.slice(0, from + 1)) && /^(?:d|k|f|m)$/.test(text.slice(from + 1, end))) from++;
  if (englishUnits(text.slice(from, end).replace(/gh/g, "").replace(/mb$/, "m")).length >= 2) found.push(["en-cluster", from, end]);
}

const TAGGERS: Record<Language, (text: string, found: Found[]) => void> = { ru: russianTags, kk: kazakhTags, en: englishTags };
const LONG_TAG: Partial<Record<Language, PatternTag>> = { ru: "ru-long", kk: "kk-long" };

/** Syllables and reading difficulties of one word. */
export function analyzeWord(raw: string, language: Language): WordPhonetics {
  const word = phoneticForm(raw);
  const spans: PatternSpan[] = [];
  const tags = new Set<PatternTag>();
  const parts = hyphenParts(word);
  const split: string[] = [];
  parts.forEach(({ text, start }, i) => {
    const found: Found[] = [];
    TAGGERS[language](text, found);
    for (const [tag, from, to] of found) { spans.push({ tag, start: start + from, end: start + to }); tags.add(tag); }
    const own = SPLITTERS[language](text);
    const long = LONG_TAG[language];
    if (long && own.length >= LONG_WORD_SYLLABLES) tags.add(long);
    if (i + 1 < parts.length) own[own.length - 1] += "-";
    split.push(...own);
  });
  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  const order: PatternTag[] = PATTERN_TAGS[language];
  return { word, language, syllables: joinVowelless(split), spans, tags: order.filter(tag => tags.has(tag)) };
}
