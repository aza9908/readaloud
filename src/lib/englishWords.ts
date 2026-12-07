// English spelling variants the reading cursor accepts as the same word. Pure, shared by the
// app, the hotword list (expectedWords) and the tests.
//
// A recogniser writes what it heard in its own conventions: "dont" or "do not" for a page's
// "don't", "two" for "2", "color" for "colour". None of these is a reading error, so each is
// credited as the page word. Different words never become interchangeable through these rules:
// every rule maps one written word to the spoken forms of that same word.

const LATIN_WORD = /^[a-z]+(?:'[a-z]+)*$/u;
const isLatin = (word: string) => LATIN_WORD.test(word);

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven",
  "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function underHundred(n: number): string[] {
  if (n < 20) return [ONES[n]];
  return n % 10 ? [TENS[Math.floor(n / 10)], ONES[n % 10]] : [TENS[n / 10]];
}

function underThousand(n: number, and: boolean): string[] {
  if (n < 100) return underHundred(n);
  const rest = n % 100;
  return [ONES[Math.floor(n / 100)], "hundred", ...(rest ? [...(and ? ["and"] : []), ...underHundred(rest)] : [])];
}

/**
 * The ways a number written in digits is said in English, as separate words ("21" → twenty one).
 * 0-9999; years such as 1999 also as "nineteen ninety nine". Undefined for anything else.
 */
export function spellEnglishNumber(digits: string): string[][] | undefined {
  if (!/^\d{1,4}$/u.test(digits) || (digits.length > 1 && digits.startsWith("0"))) return undefined;
  const n = Number(digits);
  const forms: string[][] = [];
  const add = (form: string[]) => { if (!forms.some(known => known.join(" ") === form.join(" "))) forms.push(form); };
  for (const and of [false, true]) {
    if (n < 1000) add(underThousand(n, and));
    else {
      const rest = n % 1000;
      add([...underHundred(Math.floor(n / 1000)), "thousand", ...(rest ? [...(and && rest < 100 ? ["and"] : []), ...underThousand(rest, and)] : [])]);
    }
  }
  // Years and house numbers: 1999 "nineteen ninety nine", 1905 "nineteen oh five".
  if (n >= 1100 && n % 100 !== 0 && n % 1000 >= 100) {
    const high = Math.floor(n / 100), low = n % 100;
    add([...underHundred(high), ...(low < 10 ? ["oh", ONES[low]] : underHundred(low))]);
  }
  if (n >= 1100 && n < 10000 && n % 100 === 0 && n % 1000 !== 0) add([...underHundred(n / 100), "hundred"]);
  return forms;
}

// "n't" after these words means "not": don't → do not.
const NOT_BASES = new Set(["do", "does", "did", "is", "are", "was", "were", "have", "has", "had", "could", "would",
  "should", "must", "need", "might", "ought", "dare"]);
const IRREGULAR: Record<string, string[][]> = {
  "can't": [["can", "not"], ["cannot"]], "won't": [["will", "not"]], "shan't": [["shall", "not"]],
  "let's": [["let", "us"]], "i'm": [["i", "am"]], "ain't": [["am", "not"], ["is", "not"], ["are", "not"]],
};
// "'s" and "'d" are contractions only after these words; elsewhere "'s" is a possessive (Bruno's).
const PRONOUNS = new Set(["i", "you", "he", "she", "it", "we", "they", "that", "this", "there", "here", "what",
  "where", "who", "how", "when", "why", "everyone", "everything", "nobody", "somebody", "someone"]);

/** The full forms of a contraction ("don't" → do not), or none. */
export function contractionExpansions(word: string): string[][] {
  const lower = word.toLowerCase().replace(/[’‘ʼ]/gu, "'");
  if (IRREGULAR[lower]) return IRREGULAR[lower];
  const at = lower.lastIndexOf("'");
  if (at <= 0) return [];
  const base = lower.slice(0, at), ending = lower.slice(at + 1);
  if (ending === "t" && base.endsWith("n") && NOT_BASES.has(base.slice(0, -1))) return [[base.slice(0, -1), "not"]];
  if (ending === "re") return [[base, "are"]];
  if (ending === "ve") return [[base, "have"]];
  if (ending === "ll") return [[base, "will"]];
  if (ending === "m" && base === "i") return [["i", "am"]];
  if (!PRONOUNS.has(base)) return [];
  if (ending === "s") return [[base, "is"], [base, "has"]];
  if (ending === "d") return [[base, "would"], [base, "had"]];
  return [];
}

// British spellings and their American forms: the recogniser writes one, a book prints the other.
const OUR_STEMS = ["colo", "favo", "flavo", "hono", "humo", "labo", "neighbo", "behavio", "harbo", "rumo", "armo",
  "odo", "vapo", "savio", "parlo", "endeavo", "glamo", "vigo", "rigo", "splendo", "clamo", "tumo"];
const BRITISH: Array<[RegExp, string]> = [
  [new RegExp(`^(${OUR_STEMS.join("|")})ur`, "u"), "$1r"],
  [/^(cent|theat|met|lit|fib|sab|spect|lust|calib|meag)re(s|d)?$/u, "$1er$2"],
  [/^(real|recogn|organ|apolog|memor|critic|emphas|summar|sympath|agon|surpr)is(e|es|ed|ing|ation)$/u, "$1iz$2"],
  [/^(trave|cance|labe|mode|signa|quarre|marve|channe|fue|tunne|jewe|dia|tota|pedd|level)ll(ed|ing|er|ers)$/u, "$1l$2"],
  [/^grey(s|er|est|ish)?$/u, "gray$1"],
  [/^(defen|offen|licen|preten)ce(s)?$/u, "$1se$2"],
  [/^jewellery$/u, "jewelry"], [/^pyjamas$/u, "pajamas"], [/^aeroplane(s)?$/u, "airplane$1"], [/^programme(s)?$/u, "program$1"],
  [/^tyre(s)?$/u, "tire$1"], [/^plough(s|ed|ing)?$/u, "plow$1"], [/^cosy$/u, "cozy"], [/^mould(s|y)?$/u, "mold$1"],
  [/^moustache(s)?$/u, "mustache$1"], [/^cheque(s)?$/u, "check$1"], [/^storey(s)?$/u, "story$1"], [/^practis(e|es|ed|ing)$/u, "practic$1"],
];

/** One written form for an English word: lowercase, no apostrophes, American spelling. */
export function foldEnglish(word: string): string {
  let folded = word.toLowerCase().replace(/[’‘ʼ']/gu, "");
  for (const [pattern, replacement] of BRITISH) {
    if (pattern.test(folded)) { folded = folded.replace(pattern, replacement); break; }
  }
  return folded;
}

/**
 * The recogniser heard the page word with a plural ending added or dropped ("rocket" for
 * "rockets"). Only words of five letters or more: "cat"/"cats" stays a real difference.
 */
export function isPluralSlip(target: string, heard: string): boolean {
  if (!isLatin(target) || !isLatin(heard)) return false;
  const a = foldEnglish(target), b = foldEnglish(heard);
  if (a === b || Math.min(a.length, b.length) < 5) return false;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return long === short + "s" || long === short + "es" || (short.endsWith("y") && long === short.slice(0, -1) + "ies");
}

/** Contraction endings a recogniser may write as a separate word ("don t"). */
const SPLIT_ENDINGS = new Set(["t", "s", "re", "ve", "ll", "d", "m"]);

/**
 * How many heard words make up the English page word (its lexical parts), counting only the
 * variants above: 0 when none applies. `heard` holds folded tokens (lowercase, apostrophes kept).
 */
export function englishWidth(parts: string[], heard: string[], offset: number): number {
  const first = heard[offset];
  if (!first || !parts.length) return 0;
  // A number: digits on the page, words heard ("21" read as "twenty one"), or the reverse.
  if (parts.length === 1 && /^\d+$/u.test(parts[0])) {
    for (const form of spellEnglishNumber(parts[0]) ?? []) {
      if (form.every((word, i) => heard[offset + i] === word)) return form.length;
    }
    return 0;
  }
  if (!parts.every(isLatin)) return 0;
  if (/^\d+$/u.test(first)) {
    const said = parts.join(" ");
    return (spellEnglishNumber(first) ?? []).some(form => form.join(" ") === said) ? 1 : 0;
  }
  if (!isLatin(first)) return 0;
  const target = parts.map(foldEnglish).join("");
  if (foldEnglish(first) === target) return 1;
  const second = heard[offset + 1];
  if (parts.length === 1) {
    for (const form of contractionExpansions(parts[0])) {
      if (form.every((word, i) => heard[offset + i] !== undefined && foldEnglish(heard[offset + i]) === word)) return form.length;
    }
  }
  // A contraction or a compound written apart: "don t", "can not", "every one".
  if (second && isLatin(second) && (SPLIT_ENDINGS.has(second) || target.length >= 6) && foldEnglish(first + second) === target) return 2;
  return 0;
}

/**
 * A heard contraction that stands for the next two page words ("don't" read for "do not").
 * Returns how many page words it covers (2), or 0.
 */
export function contractionCovers(heard: string, page: string[][]): number {
  if (!heard || !isLatin(heard) || page.length < 2) return 0;
  const said = page.slice(0, 2).map(parts => parts.map(foldEnglish).join(""));
  return contractionExpansions(heard).some(form => form.length === 2 && form[0] === said[0] && form[1] === said[1]) ? 2 : 0;
}

/** Page words for the server's hotwords: digits spelled the way they are said. */
export function spokenEnglish(word: string): string[] {
  if (!/^\d+$/u.test(word)) return [word];
  return spellEnglishNumber(word)?.[0] ?? [word];
}
