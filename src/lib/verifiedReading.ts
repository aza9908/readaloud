import { kazakhSplitWidth } from "./kazakhWord";
import { foldWord, isProfane } from "../../server/profanity.mjs";
import type { ReadingAttempt } from "./readingAttempt";
import type { Language } from "./types";
import { contractionCovers, englishWidth } from "./englishWords";

// The cursor and parent metrics commit only the uninterrupted, exact prefix of a final utterance.
// ASR vocabularies often drop the dots over ё ("пошёл" comes back as "пошел", and server models
// usually have no ё at all), so a book word with ё never matched and the cursor froze on it.
// ё and е are folded on both sides, except where the dots change the word: все/всё, осел/осёл...
const distinctDots = new Set(["всё", "осёл", "нёбо", "падёж", "совершённый", "совершённо"]);
export const foldDots = (part: string) => distinctDots.has(part) ? part : part.replace(/ё/gu, "е");

// Recognizers write numbers as digits ("3 поросенка") while books spell them out, and the
// reverse. A digit is credited only against a spelled form of the same number; two different
// words never become interchangeable through this table.
const numberForms = new Map<string, Set<string>>();
const spell = (digits: string, ...forms: string[]) => {
  const set = numberForms.get(digits) ?? new Set<string>();
  for (const form of forms) set.add(form);
  numberForms.set(digits, set);
};
const softRu = (word: string) => [word, word.slice(0, -1) + "и"];
spell("0", "ноль", "нуль", "нөл", "zero");
spell("1", "один", "одна", "одно", "одну", "одного", "одной", "одному", "одним", "одном", "бір", "one");
spell("2", "два", "две", "двух", "двум", "двумя", "екі", "two");
spell("3", "три", "трех", "трем", "тремя", "үш", "three");
spell("4", "четыре", "четырех", "четырем", "четырьмя", "төрт", "four");
spell("5", ...softRu("пять"), "five");
spell("6", ...softRu("шесть"), "алты", "six");
spell("7", ...softRu("семь"), "жеті", "seven");
spell("8", "восемь", "восьми", "сегіз", "eight");
spell("9", ...softRu("девять"), "тоғыз", "nine");
spell("10", ...softRu("десять"), "ten");
const teens = ["одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать",
  "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать", "двадцать", "тридцать"];
teens.forEach((word, i) => spell(String(i < 10 ? 11 + i : 30), ...softRu(word)));
["eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"]
  .forEach((word, i) => spell(String(11 + i), word));
spell("20", "жиырма"); spell("30", "отыз", "thirty");
spell("40", "сорок", "сорока", "қырық", "forty"); spell("50", "пятьдесят", "пятидесяти", "елу", "fifty");
spell("60", "шестьдесят", "алпыс", "sixty"); spell("70", "семьдесят", "жетпіс", "seventy");
spell("80", "восемьдесят", "сексен", "eighty"); spell("90", "девяносто", "тоқсан", "ninety");
spell("100", "сто", "ста", "жүз", "hundred"); spell("1000", "тысяча", "тысячу", "тысячи", "мың", "thousand");
const sameNumber = (a: string, b: string) => numberForms.get(a)?.has(b) || numberForms.get(b)?.has(a) || false;

// Some Kazakh recognizers join a name or split a compound without changing its sounds.
const kazakhWordBreaks = new Map([
  ["ертөстік", ["ер", "төстік"]],
  ["ержеткенде", ["ер", "жеткенде"]],
]);
const lexicalParts = (word: string) => (word.normalize("NFKC").toLowerCase().replace(/[’‘]/gu, "'")
  .match(/[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}\p{N}]+)*/gu) ?? [])
  .flatMap(part => kazakhWordBreaks.get(part) ?? [foldDots(part)]);

export const UNKNOWN_WORD = "[unk]";
/**
 * A swear word the recogniser wrote is treated as not understood: it is never credited and never
 * shown back to the child ("Слышу «…»"). A word that is on the page itself is kept.
 */
const screenProfanity = (word: string, page: Set<string>) => isProfane(word) && !page.has(foldWord(word)) ? UNKNOWN_WORD : word;
// Hesitations and one- or two-letter fragments a recognizer inserts between real words.
const fillers = new Set(["э", "ээ", "эм", "мм", "ну", "а", "ой", "ah", "uh", "um", "erm"]);
const isStray = (token: string) => token !== UNKNOWN_WORD && (fillers.has(token) || [...token].length <= 2);
export const MIN_WORD_CONFIDENCE = 0.82;

// Short function words the recogniser often drops when a child says them alone (functionWords).
const functionWords = new Set([
  // Russian: prepositions, conjunctions, particles, pronouns and «быть».
  "без", "для", "над", "под", "при", "про", "через", "перед", "или", "если", "тоже", "даже", "лишь", "уже", "ещё", "еще",
  "вот", "вон", "там", "тут", "так", "как", "где", "кто", "что", "чем", "чего", "это", "эта", "этот", "эти", "тот", "та", "те",
  "мне", "меня", "мной", "тебе", "тебя", "себе", "себя", "его", "её", "ее", "ему", "ей", "ими", "их", "нам", "нас", "вам", "вас",
  "она", "оно", "они", "ним", "ней", "нём", "нем", "них", "был", "была", "было", "были", "будь", "есть", "нет", "уж", "бы", "ль",
  "ли", "же", "ж", "ни", "не", "да", "но", "и", "а", "ну", "ой", "ах", "эх",
  // Kazakh: pronouns, postpositions and particles.
  "мен", "сен", "ол", "біз", "сіз", "олар", "бұл", "сол", "осы", "және", "мен", "пен", "бен", "да", "де", "та", "те", "ма", "ме",
  "ба", "бе", "па", "пе", "үшін", "деп", "еді", "екен", "ғой", "қой", "жоқ", "бар", "әлі", "тек",
]);
const isFunctionWord = (word: string) => functionWords.has(word) && [...word].length <= 5;
const shortEnglishFunctionWords = new Set("a an the of to at in on by as for and but or was is are be has had did not".split(" "));

/**
 * Russian homophone spellings (ruSounds): the recogniser writes a word as it sounds. `said` is the
 * heard token, `word` the page word, both lexical parts (lower case, ё folded).
 */
function russianSounds(word: string, said: string) {
  if (!/^[а-яё]+$/u.test(word) || !/^[а-яё]+$/u.test(said)) return false;
  // «умывается» / «умываться»: the same sound, either spelling.
  const reflexive = (w: string) => w.replace(/ться$/u, "тся");
  if (/тс[яь]$|тьс[яь]$/u.test(word) && reflexive(word) === reflexive(said)) return true;
  // «белого» heard «белова» / «белово», «его» heard «ево».
  const genitive = /^(.*[ео])го$/u.exec(word);
  if (genitive && /^(.*[ео])в[оа]$/u.exec(said)?.[1] === genitive[1]) return true;
  // «что», «чтобы», «ничто»… heard with «ш».
  if (word.includes("чт") && word.replace(/чт/gu, "шт") === said) return true;
  return false;
}

/**
 * The cursor's Russian homophone rule for one page word and one heard token (both lower case, ё
 * folded), for the word benchmark (speech/evaluation/word-score.mjs): on only while the ruSounds rule is.
 */
export function russianHomophone(word: string, said: string) {
  return !!VerifiedReadingCursor.rules.ruSounds && russianSounds(word, said);
}

export class VerifiedReadingCursor {
  /**
   * Reading rules that differ from the release before 2026-12-11, as numbers (1 on, 0 off) so an
   * evaluation can score the old rules as a same-run control (SIM_TUNE / LAT_TUNE):
   *  - passContext: a word passed over after two misses may still be heard again at the start of the
   *    next attempt when the next word follows at once («бабушка испекла», said a third time and read
   *    on): the next word is credited. Before, the cursor stayed on it with «Слышу «бабушка»».
   *  - lateCredit (off): that third attempt, heard exactly, credits the passed word. Off because the
   *    scorecard credited a substituted word once this way (word-by-word reading prepends the last
   *    attempt as audio context and biases the decoder towards the word before the cursor).
   *  - falseStart: one false start of the word the reader is on («баб бабушка», «the th the»), or
   *    one [unk] right before it, is passed when the whole word follows at once; before, it counted
   *    as a miss (two of them passed the word although it was read), or held the word ([unk]).
   *  - readOn (2026-12-12, «русский опять курсор застревает»): the reader has gone on to the NEXT page
   *    word, heard exactly (3+ letters, or followed by the word after it), while the cursor word was
   *    not heard or heard wrong: the cursor follows by that one word (never credited). 1: after one
   *    failed attempt (before: only a 5+ letter word or two words in a row), or at once past a short
   *    word («и», «с», «но»; before: only with a 5+ letter word next); 2: past any word at once
   *    (an omission then no longer holds the page). Without it a word the server drops (word by word,
   *    «ним», «лиса», «но»…) cost the next word as well: it was spent as the second miss, the cursor
   *    then stood one word behind the reader and every following word was refused in turn.
   *  - functionWords: Russian / Kazakh function words of up to four letters («мне», «она», «был»,
   *    «уж», «бы», «мен», «бұл») may be passed over on the first attempt like one- and two-letter
   *    words: said alone the recogniser often writes nothing for them.
   *  - ruSounds: a Russian word written by the recogniser as it sounds is the page word: «-тся» /
   *    «-ться», «-ого» / «-его» heard «-ово» / «-ова» / «-ево», «что» / «чтобы» heard «што» / «штобы».
   *    Homophones only: an ending or a letter that changes the sound («лиса» / «лисы», «мел» / «мель»)
   *    is still a different word.
   *  - enReadOn (2026-12-20, word-by-word reading «курсор застревает на 2-3 секунды»): readOn on English
   *    pages too. Word by word every answer holds one word; a word heard wrong once («too» for «to»,
   *    «near» for «Nia») left the cursor one word behind the reader, every following word was then
   *    spent as a miss and passed (39 % of the words of English word-by-word pages, none credited).
   *  - emptyTiny (2026-12-20): a one- or two-letter Russian word («и», «в», «с») said on its own whose
   *    final result is empty or [unk] is passed at once (never credited): the recogniser writes nothing
   *    for it alone, and the cursor otherwise waited until the reader's next word had been decoded.
   *  - passOn (2026-12-20): when the second miss passes the cursor word and the word heard in its
   *    place, said alone on a final result, is exactly the next page word, that word was read: it is
   *    credited and the cursor goes on after it. Before, the cursor landed on the word just read,
   *    stood one word behind the reader and every following word was spent as a miss in turn.
   *  - wordRun (2026-12-20): reading word by word, the last two final results, each one word, are two
   *    consecutive page words heard exactly, 1-6 words past the cursor: the reader is there. Both are
   *    credited and the words between are passed over (never credited). Without it a cursor two words
   *    behind a word-by-word reader never caught up: every word it heard was a later one.
   */
  static rules = { passContext: 1, lateCredit: 0, falseStart: 1, readOn: 1, ruReadOn: 0, functionWords: 0, ruSounds: 1, tinyMiss: 0, misreadOn: 0, phraseRetry: 1, partialMiss: 1, catchUp: 1, enReadOn: 1, emptyTiny: 1, passOn: 1, wordRun: 1 };
  private words: string[] = [];
  private parts: string[][] = [];
  /** Folded page words, so a book's own word is never mistaken for swearing. */
  private pageWords = new Set<string>();
  private index = 0;
  private verifiedSince = 0;
  private pending = false;
  private discardPending = false;
  private misses = 0;
  /** The last final result when it was a single token (wordRun), with the cursor it was heard at. */
  private lastAlone?: { token: string; at: number };
  private missedPhrase: string[] = [];
  /** The word passed over after two misses, while the cursor still waits right after it. */
  private passedWord = -1;
  /** Something was said at the cursor word that the recogniser could not write ([unk]): not a miss,
   *  but evidence the reader was there, so the next page word heard exactly may be followed (readOn). */
  private unheard = false;
  /** The cursor word a partial result already charged a miss to (partialMiss), until the phrase ends. */
  private partialMissAt = -1;
  private omission?: { index: number; through: number; depth: number; repeated: boolean; insertion?: string[] };
  /** The book language takes precedence over script detection on short pages. */
  private russianPage = false;
  private englishPage = false;
  private kazakhPage = false;
  private get tracksAttempts() { return this.russianPage || this.kazakhPage; }
  private phrase?: { start: number; tokens: number; resumed?: boolean };

  get cursor() { return this.index; }
  get isKazakh() { return this.kazakhPage; }
  get length() { return this.words.length; }
  get awaitingRetry() { return this.tracksAttempts && this.misses === 1 && this.partialMissAt !== this.index; }
  /** Isolated, repeated evidence for the marker only. Never match a
   * previous line, a filler, a fragment or a token elsewhere on this page. */
  sameRetry(text: string, first: string) {
    if (!this.russianPage || (!this.awaitingRetry && !first)) return false;
    const words = text.trim().split(/\s+/u, 4);
    if (words.length > 3) return false;
    const tokens = this.heardTokens(words);
    if (this.awaitingRetry) {
      // A word may be split and the decoder may add a clipped ending
      // ("мышка вы", "жили были два"). Only the last token may be absent.
      const previous = this.missedPhrase;
      return tokens.length >= Math.max(1, previous.length - 1) &&
        tokens.every((token, i) => token === previous[i] && token !== UNKNOWN_WORD && !this.pageWords.has(foldWord(token)));
    }
    // For two attempts inside one utterance the primary partial must
    // already have heard the first and the stream must hear both.
    return tokens.length === 2 && tokens[0] === tokens[1] && tokens[0] === first &&
      !this.pageWords.has(foldWord(first)) && this.repeatedAttempt(this.index, tokens, 0);
  }
  get isPageComplete() { return this.index >= this.words.length; }
  wordAt(index: number) { return this.words[index] ?? ""; }

  private nextWord(index: number) {
    while (index < this.parts.length && !this.parts[index].length) index++;
    return index;
  }

  setPage(words: string[], start = 0, language?: Language) {
    this.words = words;
    this.englishPage = language === "en";
    // Bookser is printed in Latin script even in a Cyrillic sentence.
    this.parts = words.map(word => lexicalParts(language === "ru" || language === "kk"
      ? word.replace(/\bBookser\b/giu, "Буксер") : word));
    this.pageWords = new Set(words.flatMap(word => [foldWord(word), ...word.split(/[-‐‑]/u).map(foldWord)]).filter(Boolean));
    const text = words.join(" ").toLowerCase();
    this.kazakhPage = language ? language === "kk" : /[әғқңөұүһі]/u.test(text);
    this.russianPage = language ? language === "ru" : /[а-яё]/u.test(text) && !/[әғқңөұүһі]/u.test(text);
    this.seek(start);
  }

  seek(index: number) {
    this.dropPendingSpeech();
    this.index = this.nextWord(Math.min(this.words.length, Math.max(0, index)));
    this.verifiedSince = this.index;
    this.misses = 0;
    this.lastAlone = undefined;
    this.missedPhrase = [];
    this.passedWord = -1;
    this.unheard = false;
    this.partialMissAt = -1;
    this.omission = undefined;
  }

  dropPendingSpeech() { if (this.pending) this.discardPending = true; }
  beginRecognition() {
    this.pending = this.discardPending = false;
    this.phrase = this.omission = undefined;
    this.partialMissAt = -1;
  }

  private wordWidth(index: number, heard: string[], offset: number) {
    const parts = this.parts[index];
    if (!parts?.length) return 0;
    if (parts.join("") === heard[offset]) return 1;
    if (this.kazakhPage) {
      // A decoder space inside a long inflected word («егер де», «достары ның»)
      // is harmless only if ALL letters, including the ending, are present.
      const width = kazakhSplitWidth(parts.join(""), heard, offset);
      if (width) return width;
    }
    if (this.russianPage) {
      // Russian ASR modernizes the verse spelling «нейдёт» into two
      // tokens. Both sounds are required, never «не» or «идёт» alone.
      if (parts.length === 1 && parts[0] === "нейдет" && heard[offset] === "не" && heard[offset + 1] === "идет") return 2;
      // The hyphen disambiguates the particle. Standalone все/всё
      // remain distinct, including before unrelated words.
      if (parts.length === 2 && parts[0] === "всё" && parts[1] === "таки") {
        if (heard[offset] === "всетаки") return 1;
        if (heard[offset] === "все" && heard[offset + 1] === "таки") return 2;
      }
    }
    if (parts.length === 1 && heard[offset] && sameNumber(parts[0], heard[offset])) return 1;
    if (parts.every((part,i) => part === heard[offset+i])) return parts.length;
    if (!this.kazakhPage && VerifiedReadingCursor.rules.ruSounds && parts.length === 1 && heard[offset] && russianSounds(parts[0], heard[offset])) return 1;
    // English: the same word in the recogniser's spelling (dont, do not, two, color).
    return englishWidth(parts, heard, offset);
  }

  // Children often repeat the start of a line after a correction. Consume only a suffix
  // they have already read. The first unconfirmed word must still be spoken.
  private repeatedPrefix(heard: string[], at: number) {
    if (this.wordWidth(at, heard, 0)) return { offset: 0, from: at };
    for (let from = Math.max(this.verifiedSince, at - 8); from < at; from++) {
      let i = this.nextWord(from), offset = 0;
      while (i < at) {
        const width = this.wordWidth(i, heard, offset);
        if (!width) break;
        offset += width;
        i = this.nextWord(i+1);
      }
      if (i === at && offset) return { offset, from: this.nextWord(from) };
    }
    return { offset: 0, from: at };
  }

  /**
   * A false start of the page word: the heard token is shorter than the word and begins like it
   * (its first two letters, or all of a one-letter token). «баб» or «ба» before «бабушка».
   */
  private falseStart(index: number, token: string | undefined) {
    const parts = this.parts[index];
    if (!token || token === UNKNOWN_WORD || parts?.length !== 1) return false;
    const word = parts[0], said = [...token], letters = [...word];
    return said.length < letters.length && said.slice(0, 2).join("") === letters.slice(0, Math.min(2, said.length)).join("");
  }

  /**
   * The same word again within the next three page words («Ну скорей же, скорей!»): a lone heard
   * token cannot tell which one was read, so it is no evidence to pass the words before it.
   */
  private repeatsSoon(index: number) {
    const word = this.parts[index]?.join("");
    for (let i = this.nextWord(index + 1), n = 0; i < this.parts.length && n < 3; i = this.nextWord(i + 1), n++) {
      if (this.parts[i].join("") === word) return true;
    }
    return false;
  }

  /** Russian and Kazakh only: there the recogniser drops (or mishears) short words said alone. */
  private tiny(index: number) {
    const word = this.parts[index]?.join("") ?? "";
    return /\p{Script=Cyrillic}/u.test(word) && (word.length <= 2 || (this.russianPage && !!VerifiedReadingCursor.rules.functionWords && isFunctionWord(word)));
  }

  /**
   * Read Along behaviour: when the word the cursor waits on has already failed once (misheard
   * or mumbled) and the child has clearly read on, find where the child is (up to 6 words ahead)
   * and follow, instead of freezing the page. Skipped words are never credited.
   * Evidence must be strong: a page word heard exactly that is followed by the next page word
   * also heard exactly, or a long word (5+ letters) that does not occur in the skipped stretch.
   * One- and two-letter words («и», «в», «по», «на») may be passed even on the first attempt,
   * because said on their own the recogniser often hears nothing at all.
   */
  private resync(heard: string[], offset: number, next: number) {
    // Only from the cursor word on: a replay of the phrase from its start never re-decides a word.
    // Past it (words matched in this same answer), only the first-attempt rules of Russian pages apply.
    if (next < this.index || (next > this.index && !this.russianPage)) return undefined;
    const atCursor = next === this.index;
    const tiny = (index: number) => this.tiny(index);
    const failed = atCursor && this.misses >= 1;
    // readOn: the reader went on to the next page word. One word only, heard exactly; never credited.
    // On a first attempt only past a short word, and only when nothing else was heard in its place.
    const rules = VerifiedReadingCursor.rules;
    // The rules of 2026-12-12 act on Russian pages only (the owner's report); Kazakh and English keep theirs.
    const ru = this.russianPage;
    // The same sound on the retry cannot be evidence for a distant
    // occurrence on the page. A following anchor can disambiguate it.
    if (this.tracksAttempts && failed && this.missedPhrase.length === 1 && heard.length === offset + 1 && heard[offset] === this.missedPhrase[0]) return;
    const readOn = ru ? (rules.readOn && rules.ruReadOn ? 2 : rules.readOn) : this.englishPage && rules.enReadOn ? rules.readOn : 0;
    const tried = failed || (atCursor && this.unheard);
    // misreadOn: a word of 3+ letters heard in place of the cursor word, then the next page word: the
    // reader read the word (wrongly or the server misheard it) and went on; it is not an omission.
    const misread = ru && !!rules.misreadOn && offset + 1 < heard.length && heard[offset] !== UNKNOWN_WORD &&
      [...heard[offset]].length >= 3 && !this.falseStart(next, heard[offset]);
    if (readOn && (tried || readOn >= 2 || tiny(next) || misread)) {
      const target = this.nextWord(next + 1);
      if (target < this.parts.length) {
        const word = this.parts[target].join(""), here = this.parts[next].join("");
        for (const at of tried || readOn >= 2 || (misread && tiny(next)) ? [offset, offset + 1] : misread ? [offset + 1] : [offset]) {
          // A token in place of the cursor word must not be the cursor word's own false start.
          if (at > offset && (heard[offset] === UNKNOWN_WORD ? false : this.falseStart(next, heard[offset]))) continue;
          const width = this.wordWidth(target, heard, at);
          if (!width || word === here) continue;
          // The word before the cursor heard again (word-by-word reading prepends the last attempt as
          // audio context) is an echo, not the reader gone on to a later word spelled the same.
          const before = next > 0 ? this.parts[next - 1]?.join("") : undefined;
          if (before === word) continue;
          const following = this.nextWord(target + 1);
          const confirmed = following < this.parts.length && this.wordWidth(following, heard, at + width) > 0;
          if (confirmed || ([...word].length >= 3 && !this.repeatsSoon(target))) return { offset: at, word: target, skipped: [next] };
        }
      }
    }
    if (!failed && !tiny(next)) return undefined;
    let target = next;
    for (let step = 0; step < 6; step++) {
      // Without a failed attempt only tiny words may be passed over.
      if (!failed && !tiny(target)) break;
      target = this.nextWord(target + 1);
      if (target >= this.parts.length) break;
      for (const substitute of failed ? [0, 1] : [0]) {
        const at = offset + substitute;
        const width = this.wordWidth(target, heard, at);
        if (!width) continue;
        const following = this.nextWord(target + 1);
        const confirmed = following < this.parts.length && this.wordWidth(following, heard, at + width) > 0;
        const word = this.parts[target].join("");
        // Retrying a miss cannot disambiguate a later occurrence of the same
        // word. Require its following word as well, even on a later attempt.
        let unique = word.length >= 5 && !(this.tracksAttempts && this.repeatsSoon(target));
        for (let i = next; unique && i < target; i++) if (this.parts[i].join("") === word) unique = false;
        if (confirmed || unique) {
          const skipped: number[] = [];
          for (let i = next; i < target; i = this.nextWord(i + 1)) skipped.push(i);
          return { offset: at, word: target, skipped };
        }
      }
    }
    return failed && ru && rules.catchUp ? this.catchUp(heard, offset, next) : undefined;
  }

  /**
   * catchUp (Russian pages): the cursor fell more than six words behind a fast reader (a stretch the
   * server did not hear, or heard wrong), and one word passed per two misses never let it catch up:
   * the rest of the page was refused. After a failed attempt, three page words heard exactly in a row
   * (or the page's last two) further on, found once only in the next 40 words, show where the reader
   * is: the cursor goes there. The run may start up to eight heard words in (a line read again in the same phrase). The words between are
   * passed over, never credited.
   */
  private catchUp(heard: string[], offset: number, next: number) {
    const found: { at: number; word: number }[] = [];
    // The run may start a few heard words in: the words before it were heard wrong too.
    for (let at = offset; at <= offset + 8 && at < heard.length; at++) {
      // From the cursor word itself: a reader who starts the line again («… на заводе были») is matched there.
      for (let target = next; target < this.parts.length && target - next <= 40; target = this.nextWord(target + 1)) {
        let i = target, o = at, run = 0;
        while (run < 3 && i < this.parts.length && o < heard.length) {
          const width = this.wordWidth(i, heard, o);
          if (!width) break;
          o += width; run++; i = this.nextWord(i + 1);
        }
        if (run >= 3 || (run === 2 && i >= this.parts.length)) found.push({ at, word: target });
      }
      if (found.length) break;
    }
    if (found.length !== 1) return undefined;
    const skipped: number[] = [];
    for (let i = next; i < found[0].word; i = this.nextWord(i + 1)) skipped.push(i);
    return { offset: found[0].at, word: found[0].word, skipped };
  }

  private heardTokens(text: string | string[]) {
    return (Array.isArray(text) ? text : text.trim().split(/\s+/u))
      .flatMap(word => word === UNKNOWN_WORD ? [word] : lexicalParts(word))
      .map(word => word === UNKNOWN_WORD ? word : screenProfanity(word, this.pageWords));
  }

  /** GigaAM may put both readings of a word in one final phrase. The
   * microphone must have recorded a separate start, and the two spellings
   * must identify a retry rather than two successive words on the page. */
  private repeatedAttempt(index: number, heard: string[], offset: number) {
    const first = heard[offset], second = heard[offset + 1];
    const parts = this.parts[index];
    if (!first || !second || parts?.length !== 1 || first === UNKNOWN_WORD || second === UNKNOWN_WORD ||
        first.length < 3 || second.length < 3 || isStray(first) || isStray(second)) return false;
    const target = parts[0];
    if (target.startsWith(first) || target.startsWith(second) || first + second === target) return false;
    const following = this.nextWord(index + 1);
    if (this.wordWidth(following, heard, offset) || this.wordWidth(following, heard, offset + 1)) return false;
    return first === second || (target.length >= 4 && first.startsWith(target.slice(0, 2)) &&
      second.startsWith(target.slice(0, 2)));
  }

  /** A stronger anchor for a boundary repair. Never search forward to
   * another copy of the line, even if the first word is a particle. */
  private uniqueRun(start: number, anchor: string[]) {
    const exact = (at: number) => {
      for (const word of anchor) {
        const part = this.parts[at];
        if (part?.length !== 1 || part[0] !== word) return false;
        at = this.nextWord(at + 1);
      }
      return true;
    };
    return exact(start) && !this.parts.some((_, i) => i !== start && exact(i));
  }

  /** A Kazakh final can contain one disputed word followed by a clear run.
   * Only resume at the adjacent pair, in order. No phonetic folding, search
   * ahead or credit for the gap. A fused pair needs the same two anchors. */
  private kazakhContinuation(index: number, heard: string[], offset: number, final: boolean) {
    const here = this.parts[index].join("");
    const following = this.nextWord(index + 1);
    const next = this.parts[following]?.join("");
    if (!next || here === next || heard[offset] === UNKNOWN_WORD) return;
    // A hyphenated word can be returned as two tokens, of which only
    // the first is right («жеп-жеңіл»). Neither half earns a point.
    if (final && this.parts[index].length === 2 && this.parts[index][0] === heard[offset] &&
        heard[offset + 1] && heard[offset + 1] !== UNKNOWN_WORD && !this.pageWords.has(foldWord(heard[offset + 1]))) {
      const run = heard.slice(offset + 2, offset + 5);
      if (new Set(run).size === 3 && run.join("").length >= 12 && this.uniqueRun(following, run))
        return { word: following, offset: offset + 2, skipped: [index] };
    }
    // «екен, үйренсем екен деген жан» contains the particle twice.
    // The next *four* words must pin down which occurrence was omitted.
    if (final && index > this.verifiedSince && offset === 0 && heard[0] === next && this.repeatsSoon(index)) {
      const run = heard.slice(0, 4);
      if (new Set(run).size === 4 && run.join("").length >= 14 && this.uniqueRun(following, run))
        return { word: following, offset: 0, skipped: [index] };
    }
    const fused = heard[offset] === here + next;
    // A longer inflection of the exact same stem can change the case
    // («ағаларын» / «ағаларының»). Let the child correct it once.
    if (!fused && here.length >= 4 && heard[offset].startsWith(here)) return;
    const start = fused ? this.nextWord(following + 1) : following;
    const second = this.nextWord(start + 1);
    const a = this.parts[start], b = this.parts[second];
    if (a?.length !== 1 || b?.length !== 1 || a[0] === b[0] ||
        this.repeatsSoon(start) || this.repeatsSoon(index)) return;
    const at = heard[offset] === a[0] ? offset : offset + 1;
    if (heard[at] !== a[0] || heard[at + 1] !== b[0]) return;
    if (a[0].length + b[0].length < 7 || a[0].length < 2 || b[0].length < 2) {
      // With short particles wait for a third distinct literal word.
      const third = this.parts[this.nextWord(second + 1)];
      if (third?.length !== 1 || third[0].length < 3 || third[0] !== heard[at + 2] ||
          third[0] === a[0] || third[0] === b[0]) return;
    }
    // A short missing particle can reappear in the final transcript. Keep
    // the existing two-look omission check in charge of that case.
    if (!final && at === offset && here.length <= 3) return;
    // One ASR token for two book words («тұлпармен»). Its grammatical
    // interpretation is ambiguous. Neither word earns a coin from a guess.
    return { word: start, offset: at, skipped: fused ? [index, following] : [index] };
  }

  /** At a cut between microphone windows, the recognizer may lose the
   * first word after an omission. Rejoin only the exact next three words
   * of an already started passage. A repeated line has no unique location. */
  private windowStart(index: number, heard: string[]) {
    if (index <= this.verifiedSince || heard.length < 3 || this.repeatsSoon(index)) return;
    const second = this.nextWord(index + 1), start = this.nextWord(second + 1);
    // At a Russian clause boundary e.g. «в нём» → «днём». Demand
    // three unambiguous following tokens, and never award either loss.
    if (!this.parts[start]) return;
    const firstCut = this.parts[index].join(""), secondCut = this.parts[second].join("");
    // A cut can also move the boundary inside a name and suffix
    // («Қожанасыр байыппен» → «қожанасырбаев пен»). Neither is
    // confirmed by a stem alone. Keep the four following literal words.
    const shifted = this.kazakhPage && firstCut.length >= 5 && heard[0].length > firstCut.length &&
      heard[0].startsWith(firstCut) && heard[1].length >= 3 && heard[1].length < secondCut.length &&
      secondCut.endsWith(heard[1]) && !this.pageWords.has(foldWord(heard[1]));
    const offset = this.parts[start][0] === heard[0] ? 0 : shifted ? 2 : 1;
    if (offset && (heard[0] === UNKNOWN_WORD || this.pageWords.has(foldWord(heard[0])))) return;
    if (this.russianPage) {
      // A recognizer can drop both short words at a new line
      // («Вот и слышит будто стон»), or fuse the pair as before.
      if (offset ? firstCut.length > 2 || secondCut.length > 4 :
          !(this.tiny(index) || isFunctionWord(firstCut)) || !this.tiny(second)) return;
    }
    // A lost word plus a mistaken one («бар деп сұрапты» → «ді
    // сұрапты») needs longer literal evidence than a simple cut.
    const width = this.kazakhPage && offset ? 4 : 3;
    const anchor = heard.slice(offset, offset + width);
    if (new Set(anchor).size < width || anchor.join("").length < 11 ||
        anchor.some(s => s === UNKNOWN_WORD || s.length < 2) ||
        anchor.includes(this.parts[index].join("")) || anchor.includes(this.parts[second]?.join(""))) return;

    if (!this.uniqueRun(start, anchor)) return;
    return { word: start, offset, skipped: [index, second] };
  }

  /** A proper name may be split or merged with the next English word.
   * Rejoin only on primary evidence. Never match a word by its sound or
   * turn either of the missing words into credit. */
  private englishContinuation(index: number, heard: string[], offset: number, final: boolean) {
    const skipped: number[] = [];
    let at = index;
    const boundary = final && index > this.verifiedSince && !offset;
    for (let loss = 1; loss <= (boundary ? 3 : 2); loss++) {
      if (!this.parts[at] || this.repeatsSoon(at)) return;
      skipped.push(at);
      at = this.nextWord(at + 1);
      // A new window may begin directly after a clipped short clause
      // («was I saying?»). Require two function words and five exact neighbours.
      if (loss === 3 && skipped.filter(i => this.parts[i].length === 1 &&
        (shortEnglishFunctionWords.has(this.parts[i][0]) || this.parts[i][0] === "i")).length < 2) return;
      const width = loss === 3 ? 5 : final && loss === 1 ? 3 : 4;
      if (this.parts.length - at < width) return;
      // A short name can become two tokens and a verb can lose its
      // inflection. Recover the following phrase only on a final result.
      // Neither the name nor the stem is a confirmed reading.
      if (final && loss === 2 && offset + 8 <= heard.length) {
        const split = heard.slice(offset, offset + 3);
        const [first, last, stem] = split;
        const name = this.parts[index][0], verb = this.parts[skipped[1]][0];
        const run = heard.slice(offset + 3, offset + 8);
        if (this.parts[index].length === 1 && this.parts[skipped[1]].length === 1 &&
            name.length >= 3 && first.length >= 2 && stem.length >= 4 &&
            Math.abs(first.length + last.length - name.length) <= 1 &&
            first[0] === name[0] && name.endsWith(last.slice(-1)) &&
            (verb === stem + "d" || verb === stem + "ed" || verb === stem + "s") &&
            split.every(w => /^[a-z]+$/u.test(w) && !this.pageWords.has(foldWord(w))) &&
            new Set(run).size === 5 && run.join("").length >= 12 &&
            run.some(t => t.length >= 4 && !shortEnglishFunctionWords.has(t)) &&
            !run.includes(name) && !run.includes(verb) && this.uniqueRun(at, run)) {
          return { word: at, offset: offset + 3, skipped };
        }
      }
      for (let extra = 0; extra <= (loss === 3 ? 0 : loss); extra++) {
        const head = offset + extra;
        if (head + width > heard.length) break;
        if (extra && (heard[head-1] === UNKNOWN_WORD || this.pageWords.has(foldWord(heard[head-1])))) break;
        const anchor = heard.slice(head, head + width);
        // «woke up saw» falls one letter short. Extend the evidence
        // rather than lowering the minimum or crediting a fragment.
        while (anchor.length < 6 && head + anchor.length < heard.length &&
          (anchor.join("").length < 10 || !anchor.some(t => t.length >= 4 && !shortEnglishFunctionWords.has(t)))) {
          anchor.push(heard[head + anchor.length]);
        }
        if (anchor.join("").length < 10 || new Set(anchor).size < (loss === 3 ? 5 : 3) ||
            !anchor.some(t => t.length >= 4 && !shortEnglishFunctionWords.has(t)) ||
            skipped.some(k => anchor.includes(this.parts[k].join("")))) continue;
        if (!this.uniqueRun(at, anchor)) continue;
        return { word: at, offset: head, skipped };
      }
    }
  }

  private compare(text: string | string[], at = this.index, follow = true, restarts?: number[], settled: "final" | "stable" | undefined = undefined) {
    const heard = this.heardTokens(text);
    // An offset from the decoder is meaningful only with the same tokenization.
    const timed = restarts?.length && typeof text === "string" && heard.length === text.trim().split(/\s+/u).length
      ? restarts : undefined;
    let retried = -1;
    const skipped: number[] = [];
    let repeat = this.repeatedPrefix(heard, at);
    // The word passed over a moment ago is taken as a repeat only when the next page word follows it
    // at once («бабушка испекла»). Said alone or before a wrong word it stays an attempt on the new
    // word: word-by-word reading prepends the last attempt as audio context, and taking that echo
    // as a repeat withheld the miss that lets the reader follow a child who reads on.
    if (repeat.offset && repeat.from <= this.passedWord && !this.wordWidth(at, heard, repeat.offset)) repeat = { offset: 0, from: at };
    let next = at, matched = 0, offset = repeat.offset;
    while (offset < heard.length && next < this.parts.length) {
      let width = this.wordWidth(next, heard, offset);
      if (!width && next >= this.index && retried < 0 && timed?.includes(offset + 1)) {
        const corrected = this.wordWidth(next, heard, offset + 1);
        if (corrected && !this.repeatsSoon(next)) {
          // "бабка … бабушка": the second pronunciation is the evidence.
          offset++;
          width = corrected;
        } else if (!corrected && this.repeatedAttempt(next, heard, offset)) {
          retried = next;
          skipped.push(next);
          next = this.nextWord(next + 1);
          offset += 2;
          continue;
        }
      }
      // A false start right before the whole word («баб бабушка»): the word was read, so it is
      // credited from the whole word heard exactly. The false start alone is never credited.
      // The same for a sound the recogniser could not write ([unk]) right before the whole word.
      if (!width && VerifiedReadingCursor.rules.falseStart && offset + 1 < heard.length &&
          (heard[offset] === UNKNOWN_WORD || this.falseStart(next, heard[offset])) && this.wordWidth(next, heard, offset + 1)) {
        offset++;
        width = this.wordWidth(next, heard, offset);
      }
      // The decoder sometimes inserts an extra token. Keep the correct
      // word only with two more literal neighbours. Never spend an echo
      // of the previous line or a future page word as an insertion.
      if (!width && settled && this.kazakhPage && follow && next >= this.index &&
          !this.pageWords.has(foldWord(heard[offset])) && this.parts[next].length === 1 &&
          this.parts[next][0] === heard[offset + 1] && !this.repeatsSoon(next)) {
        const second = this.nextWord(next + 1), third = this.nextWord(second + 1);
        const a = this.parts[second], b = this.parts[third];
        if (a?.length === 1 && b?.length === 1 && a[0] !== b[0] &&
            a[0] === heard[offset + 2] && b[0] === heard[offset + 3]) {
          offset++;
          width = 1;
        }
      }
      // A stray short sound between words ("с", "в", "э", "ну") is not a reading error the child
      // made on the page: skip that one token when the very next heard word IS the page word.
      // Nothing is credited that was not heard exactly.
      if (!width && isStray(heard[offset]) && offset + 1 < heard.length) {
        const after = this.wordWidth(next, heard, offset + 1);
        if (after && !this.wordWidth(next, [heard[offset]], 0)) { offset++; width = after; }
      }
      // English: one heard contraction for two page words ("don't" read for "do not").
      if (!width) {
        const following = this.nextWord(next + 1);
        if (contractionCovers(heard[offset], [this.parts[next], this.parts[following] ?? []])) {
          offset++;
          if (next >= this.index) matched++;
          if (following >= this.index) matched++;
          next = this.nextWord(following + 1);
          continue;
        }
      }
      if (!width) {
        // A growing Russian transcript may drop a short preposition
        // from the previously decided prefix («Когда в товарищах»).
        // Re-anchor there only with literal neighbours. Otherwise the
        // old token offset would consume the first word of the next line.
        if (follow && settled && this.russianPage && next > at && next < this.index && this.tiny(next) &&
            !this.repeatsSoon(next) && this.parts[next - 1]?.[0] === heard[offset - 1]) {
          const after = this.nextWord(next + 1);
          if (after <= this.index && this.parts[after]?.length === 1 && this.parts[after][0] === heard[offset] &&
              heard[offset].length >= 4 && (after < this.index || this.wordWidth(this.nextWord(after + 1), heard, offset + 1))) {
            next = after;
            continue;
          }
        }
        // A decoder may expand a verse form («согласья» → «согласия»).
        // Preserve the following words only at a final with an exact
        // left neighbour and a unique three-word continuation. The
        // disputed pronunciation itself never earns credit.
        if (follow && settled === "final" && this.russianPage && next >= this.index && offset > 0 &&
            this.parts[next - 1]?.[0] === heard[offset - 1] && heard[offset - 1].length >= 4 &&
            this.parts[next].length === 1 && /^[а-яё]{4,}ья$/u.test(this.parts[next][0]) &&
            heard[offset] === this.parts[next][0].slice(0, -2) + "ия" && !this.pageWords.has(foldWord(heard[offset]))) {
          const run = heard.slice(offset + 1, offset + 4);
          const exact = (start: number) => run.every((t, i) =>
            this.parts[start + i]?.length === 1 && this.parts[start + i][0] === t);
          if (new Set(run).size === 3 && run.join("").length >= 8 && exact(next + 1) &&
              !this.parts.some((_, i) => i !== next + 1 && exact(i))) {
            skipped.push(next++);
            offset++;
            continue;
          }
        }
        // The focus (follow = false) never moves over a word that was not heard.
        const continuation = follow && settled && this.kazakhPage && next >= this.index
          ? this.kazakhContinuation(next, heard, offset, settled === "final") ??
            (offset === 0 && next === this.index ? this.windowStart(next, heard) : undefined)
          : follow && settled === "final" && this.russianPage && offset === 0 && next === this.index
            ? this.windowStart(next, heard)
            : follow && settled && this.englishPage && next >= this.index
              ? this.englishContinuation(next, heard, offset, settled === "final") : undefined;
        const jump = continuation ?? (follow ? this.resync(heard, offset, next) : undefined);
        if (!jump) break;
        skipped.push(...jump.skipped);
        next = jump.word;
        offset = jump.offset;
        continue;
      }
      offset += width;
      // Count only new page positions. Revisions to an earlier part
      // of this same phrase cannot change a previous skip into a point.
      if (next >= this.index) matched++;
      next = this.nextWord(next+1);
    }
    const mismatch = offset < heard.length && next < this.parts.length ? heard[offset] : "";
    return { next, matched, mismatch, skipped, retried, repeatedFrom: repeat.offset ? repeat.from : -1, heard, offset };
  }

  preview(text: string) {
    this.pending ||= !!text.trim();
    return this.discardPending ? this.index : this.compare(text).next;
  }

  /**
   * Where the purple focus may stand after these words were just heard (a partial result): the
   * same exact matching as credit, from the cursor, but never over a word that was not heard (no
   * follow, no pass-over). Nothing is credited. `prefix` > 0: an unfinished last token of at least
   * that many letters and half the word, that begins the page word, also moves the focus on.
   */
  ahead(spoken: string | string[], prefix = 0) {
    if (this.discardPending) return this.index;
    const result = this.compare(spoken, this.index, false);
    let next = result.next;
    if (prefix > 0 && result.offset === result.heard.length - 1 && next < this.parts.length &&
        this.parts[next].length === 1) {
      const said = [...result.heard[result.offset]], word = [...this.parts[next][0]];
      if (said.length >= prefix && said.length < word.length && 2 * said.length >= word.length &&
          word.slice(0, said.length).join("") === said.join("")) next = this.nextWord(next + 1);
    }
    return next;
  }

  /**
   * ASR sometimes inserts a missing article/preposition into a fluent final.
   * Two growing windows with the same exact following words are stronger
   * evidence of an omission than the late insertion. Scope it to this phrase.
   */
  private noteOmission(index: number, heard: string[], offset: number, stableStart?: number) {
    const word = this.parts[index];
    if (word?.length !== 1 || word[0].length > 3) return;
    const next = this.nextWord(index + 1), width = this.wordWidth(next, heard, offset);
    if (!width) return;
    const second = this.nextWord(next + 1);
    if (!this.wordWidth(second, heard, offset + width)) return;
    const depth = heard.length - offset;
    const previous = this.omission;
    if (previous?.index === index) {
      if (depth > previous.depth) previous.repeated = true;
    } else {
      this.omission = { index, through: this.nextWord(second + 1), depth, repeated: false };
    }

    // A GigaAM prefix agreed across two windows already supplies two observations.
    // Require an exact left anchor in this phrase and two distinct literal words
    // after the gap. Do not infer omissions from repeats, aliases or prepended context.
    if (stableStart === undefined || !offset || stableStart + offset !== index ||
        !(isFunctionWord(word[0]) || shortEnglishFunctionWords.has(word[0])) ||
        this.repeatsSoon(index) || this.repeatsSoon(next) || this.repeatsSoon(second)) return;
    const inserted = [...heard.slice(0, offset), word[0], ...heard.slice(offset)];
    if (new Set(inserted.slice(offset - 1, offset + 3)).size !== 4) return;
    if (!inserted.every((token, i) => {
      const parts = this.parts[stableStart + i];
      return parts?.length === 1 && token === parts[0];
    })) return;
    if (this.omission) this.omission.insertion = inserted;
  }

  /**
   * After resuming inside a long phrase, another misheard inflection
   * (e.g. «сажём» for «сажён») used to discard the entire final tail.
   * Only accept a one-to-one suffix between literal anchors. There is
   * no forward search and the disputed words are always skipped.
   */
  private alignedEnding(heard: string[], start: number, offset: number, resumed: boolean, stablePair: boolean) {
    const literal = (index: number, token: string) =>
      this.parts[index]?.length === 1 && this.parts[index][0] === token;
    if (offset < 2 || !literal(start - 2, heard[offset - 2]) || !literal(start - 1, heard[offset - 1])) return;
    // A dropped word, sometimes with a short conjunction, followed
    // by the complete rest of the page. Require a confirmed left pair
    // and a unique literal ending. Do not scan ahead or credit the gap.
    const missing = this.parts.length - start - (heard.length - offset);
    if (stablePair && (missing === 1 || (missing === 2 && this.tiny(start))) &&
        heard.length - offset >= 4 && this.uniqueRun(start - 2, heard.slice(offset - 2, offset))) {
      const tail = heard.slice(offset);
      const gap = Array.from({ length: missing }, (_, i) => start + i);
      if (new Set(tail).size >= 4 && tail.join("").length >= 15 &&
          gap.every(i => this.parts[i].length === 1 && !tail.includes(this.parts[i][0]) && !this.repeatsSoon(i)) &&
          this.uniqueRun(start + missing, tail)) return { next: this.parts.length, skipped: gap };
    }
    const skipped: number[] = [];
    let run = 0, next = start;
    for (let i = offset; i < heard.length; i++, next++) {
      const said = heard[i];
      if (literal(next, said)) { run++; continue; }
      const parts = this.parts[next];
      if (parts?.length !== 1 || skipped.length >= 2 || (skipped.length && run < 2)) return;
      const word = parts[0];
      if (word.length < 5 || word.length !== said.length || !said.startsWith(word.slice(0, -2)) ||
          this.pageWords.has(foldWord(said)) || !/^[а-яё]+$/u.test(said)) return;
      skipped.push(next);
      run = 0;
    }
    if (skipped.length && run >= 3 && new Set(heard.slice(-3)).size === 3) {
      // A slow probe may have committed only the two words before the
      // disputed ending. A final with the same pair and a unique literal
      // tail is sufficient, even without an intermediate repair window.
      const tail = heard.slice(-3);
      if (resumed || (stablePair && tail.join("").length >= 12 &&
          this.uniqueRun(start - 2, heard.slice(offset - 2, offset)) &&
          this.uniqueRun(next - 3, tail))) return { next, skipped };
    }
    // A changed ending («столбовой» / «столбовою», «старый» /
    // «старая») need not discard an exact, unique final noun.
    // A two-letter change also requires a unique preceding pair.
    if (next === this.parts.length && start === next - 2 && skipped.length === 1 && run === 1 &&
        heard[offset + 1].length >= 7 && this.uniqueRun(next - 1, [heard[offset + 1]])) {
      const said = heard[offset];
      const single = said.length >= 7 && said.slice(0, -1) === this.parts[start][0].slice(0, -1);
      if (single || (said.length >= 6 && this.uniqueRun(start - 2, heard.slice(offset - 2, offset))))
        return { next, skipped };
    }
  }

  /** wordRun: two single-word finals in a row are two consecutive page words 1-6 words past the cursor. */
  private wordRunJump(text: string) {
    const heard = this.heardTokens(text).filter(token => token !== UNKNOWN_WORD);
    const previous = this.lastAlone;
    this.lastAlone = heard.length === 1 ? { token: heard[0], at: this.index } : undefined;
    if (!VerifiedReadingCursor.rules.wordRun || this.kazakhPage || heard.length !== 1 || !previous || previous.at !== this.index) return undefined;
    const exact = (index: number, token: string) => this.parts[index]?.length === 1 && this.parts[index][0] === token;
    if (exact(this.index, heard[0])) return undefined;
    let first = this.index;
    for (let step = 1; step <= 6; step++) {
      first = this.nextWord(first + 1);
      const second = this.nextWord(first + 1);
      if (second >= this.parts.length) return undefined;
      if (!exact(first, previous.token) || !exact(second, heard[0])) continue;
      if ([...previous.token].length + [...heard[0]].length < 5) return undefined;
      const skipped: number[] = [];
      for (let i = this.index; i < first; i = this.nextWord(i + 1)) skipped.push(i);
      const before = this.index;
      this.index = this.nextWord(second + 1);
      this.verifiedSince = this.index;
      this.misses = 0;
      this.passedWord = -1;
      this.unheard = false;
      this.missedPhrase = [];
      this.lastAlone = undefined;
      this.beginRecognition();
      return { advanced: this.index - before, matched: 2, mismatch: "", struggled: [] as number[], accepted: true, skipped, recovered: [] as number[] };
    }
    return undefined;
  }

  /** stablePartial is only for the server's two-window agreement, never for live hints. */
  confirm(text: string, final = true, stablePartial = false, attempt?: ReadingAttempt) {
    if (final && !this.discardPending) {
      const run = this.wordRunJump(text);
      if (run) return run;
    }
    const before = this.index;
    const phrase = this.phrase ?? {start: before, tokens: 0};
    const restarts = final && this.tracksAttempts ? attempt?.restarts : undefined;
    const settled = final ? "final" : stablePartial ? "stable" : undefined;
    let result = this.discardPending
      ? {next: before, matched: 0, mismatch: "", skipped: [] as number[], retried: -1, repeatedFrom: -1, offset: 0}
      : this.compare(text, phrase.start, true, restarts, settled);
    let tokens = result.offset;
    // phraseRetry: the phrase passed a word earlier (a skip or a read-on on a partial result), which
    // the replay from its start no longer repeats (the cursor has moved), so the words heard after it
    // were dropped: «малину свернула» left the cursor on «свернула». Continue from the cursor with the
    // words heard after those already taken.
    if (!this.discardPending && VerifiedReadingCursor.rules.phraseRetry && result.next < before && phrase.tokens > 0) {
      const rest = this.heardTokens(text).slice(phrase.tokens);
      const retry = this.compare(rest, before, true, undefined, settled);
      if (retry.next >= before) { result = retry; tokens = phrase.tokens + retry.offset; }
    }
    // Only a primary final with preceding partial evidence can retain a
    // suffix after a changed ending.
    const resumed = !!phrase.resumed || (this.misses > 0 && result.skipped.includes(before));
    if (final && this.russianPage && !this.discardPending &&
        VerifiedReadingCursor.rules.catchUp && result.mismatch && result.next >= before) {
      const heard = this.heardTokens(text);
      const stablePair = before === result.next && before - phrase.start >= 2 && phrase.tokens === tokens;
      // With no delivered partial, a complete two-window agreement can
      // still anchor the final pair. Only the literal noun earns credit.
      const agreedEnd = attempt?.agreedWords === heard.length && heard.length >= 4 &&
        result.next === this.parts.length - 2 && tokens === heard.length - 2 && !result.skipped.length;
      const tail = (this.phrase || agreedEnd) && this.alignedEnding(heard, result.next, tokens, resumed, stablePair);
      if (tail) {
        result.matched += tail.next - result.next - tail.skipped.length;
        result.skipped.push(...tail.skipped);
        result.next = tail.next;
        result.mismatch = "";
      }
    }
    const accepted = !this.discardPending && !result.mismatch && result.next >= before;
    const advanced = Math.max(0, result.next - before);
    const matched = advanced ? result.matched : 0;
    // The word passed over a moment ago, heard exactly at the start of this attempt: it was read
    // (on the third try), so it is credited now. Once, and only while the cursor waits right after it.
    const recovered: number[] = [];
    const passedWord = this.passedWord;
    if (passedWord >= 0 && VerifiedReadingCursor.rules.lateCredit && result.repeatedFrom >= 0 &&
        result.repeatedFrom <= passedWord && phrase.start === this.nextWord(passedWord + 1)) {
      recovered.push(passedWord);
      this.passedWord = -1;
    }
    this.index += advanced;
    if (advanced) { this.passedWord = -1; this.unheard = false; }
    if (matched || result.retried >= 0) this.misses = 0;
    if (result.retried >= 0 && this.index === this.nextWord(result.retried + 1)) {
      this.passedWord = result.retried;
      this.verifiedSince = result.retried;
    }
    let mismatch = final && result.next >= this.index ? result.mismatch : "";
    // partialMiss: a long phrase (a fast reader's whole sentence) used to charge nothing until its final
    // result, so a word heard wrong held the cursor while the reader read on, and the cursor fell
    // many words behind. A partial result whose word at the cursor is wrong AND is followed by two
    // more words is an attempt: one miss, once per cursor word and phrase.
    const r = result as { heard?: string[]; offset?: number };
    let charged = false;
    if (!final && this.russianPage && VerifiedReadingCursor.rules.partialMiss && !this.discardPending && result.mismatch && result.mismatch !== UNKNOWN_WORD &&
        result.next === this.index && this.partialMissAt !== this.index && r.heard && r.offset !== undefined && r.offset + 2 < r.heard.length) {
      mismatch = result.mismatch;
      charged = true;
    }
    // The final result of that phrase is the same attempt: one phrase never charges a word twice (an
    // omission or a misreading still holds the page once, deviceReading.browser.mjs «Повтори «На»»).
    if (final && mismatch && this.partialMissAt === this.index) mismatch = "";
    // Not written at the cursor: an [unk], or a final that held only the words before it (the audio
    // context the app prepends, heard again) although the reader said something after them.
    if (mismatch === UNKNOWN_WORD || (final && !advanced && !this.discardPending && result.repeatedFrom >= 0 && !result.mismatch)) this.unheard = true;
    const struggled: number[] = result.retried >= 0 ? [result.retried] : [];
    const passed: number[] = [];
    // Legacy tinyMiss (off): a short word heard as another sound («а» as «да», «с» as «yes»)
    // is passed after that one miss: said alone the recogniser rarely writes it right on a retry.
    // Only for the short sound said on its own (word by word, a final result ending on it): followed
    // by more words it is an attempt like any other (an omitted «на» before «заводе» still holds once).
    const alone = final && r.heard !== undefined && r.offset === r.heard.length - 1;
    const allowed = this.russianPage && VerifiedReadingCursor.rules.tinyMiss && alone && this.tiny(this.index) && [...mismatch].length <= 3 ? 1 : 2;
    if (charged) this.partialMissAt = this.index;
    const missedAt = this.index;
    // A bare [unk] can be noise, context, a cut or a lost boundary. Only
    // a new isolated phrase with fresh voice evidence can use up a retry.
    const voicedUnknown = this.tracksAttempts && final && attempt?.voicedUnknown &&
      mismatch === UNKNOWN_WORD && !advanced && r.heard?.length === 1;
    if (mismatch && (mismatch !== UNKNOWN_WORD || voicedUnknown)) {
      this.misses++;
      const short = final && r.offset === 0 && r.heard && r.heard.length <= 3 ? r.heard : undefined;
      const token = this.tracksAttempts && mismatch !== UNKNOWN_WORD && !isStray(mismatch) &&
        !this.parts[this.index]?.join("").startsWith(mismatch);
      this.missedPhrase = token ? short ?? (alone ? [mismatch] : []) : [];
    }
    // emptyTiny: a short Russian word said alone and written as nothing is passed at once (not credited).
    let passedOn = 0;
    const emptyTiny = final && !!VerifiedReadingCursor.rules.emptyTiny && this.russianPage && !this.discardPending && !advanced &&
      this.index === before && this.tiny(this.index) && (!text.trim() || text.trim() === UNKNOWN_WORD);
    if (this.misses >= allowed || emptyTiny) {
      // Read Along behaviour: a word that failed twice is left behind so the page keeps moving.
      // It is remembered as a struggle and shown as skipped, never credited (unless the next
      // attempt starts with it, heard exactly: lateCredit).
      const passedIndex = this.index;
      struggled.push(passedIndex);
      passed.push(passedIndex);
      this.passedWord = passedIndex;
      this.index = this.nextWord(passedIndex + 1);
      // passContext: the passed word (and nothing before it) stays sayable as a repeat at the start
      // of the next attempt. Without it, nothing before the new cursor could be repeated.
      this.verifiedSince = VerifiedReadingCursor.rules.passContext ? passedIndex : this.index;
      this.misses = 0;
      // passOn: the token heard in place of the passed word is the next page word itself, said alone.
      if (VerifiedReadingCursor.rules.passOn && !this.kazakhPage && final && !emptyTiny && alone && mismatch && mismatch !== UNKNOWN_WORD &&
          this.index < this.parts.length && this.parts[this.index].length === 1 && this.parts[this.index][0] === mismatch) {
        this.index = this.nextWord(this.index + 1);
        passedOn = 1;
      }
      // A short word passed on its one miss: the sound heard may already be the reader going on, so
      // the next page word heard exactly may move the cursor on at once (readOn), as after a miss.
      this.unheard = allowed === 1;
      mismatch = "";
    }
    if (!final && this.omission) this.omission.insertion = undefined;
    if (!final && !this.discardPending && r.heard && r.offset !== undefined && result.mismatch && result.next === this.index) {
      const stableStart = stablePartial && result.repeatedFrom < 0 && !result.skipped.length ? phrase.start : undefined;
      this.noteOmission(this.index, r.heard, r.offset, stableStart);
    }
    const gap = this.omission;
    if (final) this.beginRecognition();
    else {
      this.pending ||= !!text.trim();
      // A pass on a partial result: the wrong word heard there was the attempt; the phrase goes on after it.
      const passedHere = passed.length > 0 && passed[0] === missedAt;
      this.phrase = {start: phrase.start, resumed, tokens: passedHere ? tokens + 1 : advanced ? tokens : phrase.tokens};
      if (passedHere) this.partialMissAt = -1;
    }
    const total = this.index - before;
    const skipped = total ? [...result.skipped.filter(index => index >= before && index < this.index), ...passed] : [];
    // Keep cumulative token accounting intact. Only the newly awarded
    // indices exclude the disputed word. A fresh reading may earn it later.
    // A changed prefix or an explicit restart is a correction, not just an insertion.
    const lateInsertion = final && result.repeatedFrom < 0 && gap?.insertion?.every((token, i) => r.heard?.[i] === token);
    const inserted = gap && (gap.repeated || lateInsertion) && gap.index >= before &&
      result.next >= gap.through && !skipped.includes(gap.index);
    if (inserted) skipped.push(gap.index);
    // Revisions to an already skipped prefix cannot pay for it again.
    const newlyMatched = inserted ? Math.max(0, matched - 1) : matched;
    const credited = (this.kazakhPage ? Math.max(0, Math.min(newlyMatched, total - skipped.length)) : newlyMatched) + passedOn;
    return {advanced: total, matched: credited, mismatch, struggled, accepted, skipped, recovered};
  }
}
