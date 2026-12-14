/**
 * wordPractice.ts — pronunciation practice inside the talk with Shyraq.
 *
 * The child says "давай потренируем слова" / "сөз үйренейік" / "let's practise words" or taps
 * "Тренируем слова", and the talk turns into a short word game: Shyraq says a word slowly, the
 * child repeats it, hearWord (the same forgiving check as the warm-up) decides. Right: praise and
 * the next word. Wrong once: "Почти! Послушай по слогам" and the word by syllables. Wrong twice:
 * a kind "it's a tricky one" and the next word. Five words a round, then "Правильно 4 из 5" and
 * back to chatting, with "ещё" starting another round.
 *
 * Words come from the open book's tricky words first (pickTrickyWords), then from an
 * age-appropriate starter list per language. Pure and deterministic, covered by
 * test/wordPractice.test.mjs; the talk reducer (talkSession.ts) runs it.
 */
import type { Language } from "./types";
import { isProfane } from "../../server/profanity.mjs";
import { practiceGroups, practicePronunciation } from "./practicePronunciation";
import { plainWord, type WordHearing } from "./trickyWords";
import type { VoiceMood } from "../../server/shyraq-talk.mjs";

export const ROUND_SIZE = 5;
/** Misses on one word before Shyraq kindly moves on. */
export const MAX_TRIES = 2;

/** Everyday words a child of 5 to 10 knows, two to four syllables, nothing scary. */
export const STARTER_WORDS: Record<Language, string[]> = {
  ru: ["машина", "собака", "корова", "ромашка", "бабочка", "яблоко", "малина", "конфета", "ракета", "самолёт", "черепаха", "лисичка",
    "зайчик", "медведь", "сорока", "солнышко", "кораблик", "дорога", "карандаш", "книжка", "пирожок", "капуста", "морковка", "барабан",
    "лопата", "игрушка", "улитка", "подушка", "качели", "снеговик", "ёлочка", "кузнечик", "мячик", "тарелка", "котёнок", "радуга"],
  kk: ["алма", "мысық", "балапан", "кітап", "қоян", "түлкі", "сиыр", "жылқы", "түйе", "бақа", "балық", "ағаш", "жұлдыз", "бұлт",
    "терезе", "қарындаш", "дәптер", "ойыншық", "көбелек", "тасбақа", "қарлығаш", "бүркіт", "тауық", "әтеш", "қарбыз", "алмұрт",
    "кілем", "қасық", "орындық", "домбыра", "күшік", "қозы", "ұшақ", "кеме", "велосипед", "шелек"],
  en: ["apple", "rabbit", "butterfly", "banana", "turtle", "rocket", "pencil", "garden", "monkey", "tiger", "dragon", "flower", "window",
    "yellow", "pizza", "castle", "rainbow", "robot", "kitten", "puppy", "river", "mountain", "island", "elephant", "giraffe", "penguin",
    "dinosaur", "umbrella", "sandwich", "blanket", "basket", "pumpkin", "carrot", "bicycle", "balloon", "teddy"],
};

export interface PracticeWord {
  /** As shown and checked. */
  word: string;
  /** As sent to the voice (Russian carries the stress mark). */
  spoken: string;
  /** Syllables for the card, and which one is stressed (-1 when unknown). */
  parts: string[];
  stressed: number;
  /** Syllables as the voice says them one by one (cut from one recording of the whole word). */
  voiceSyllables: string[];
  /** The syllables as the bubble shows them while they are said: "по-са-ди́л", the stress marked as it is voiced. */
  syllableText: string;
}

export function practiceWord(word: string, language: Language, bookStress?: ReadonlyMap<string, number>): PracticeWord {
  const { spoken, plan, voiceSyllables } = practicePronunciation(word, language, bookStress);
  return {
    word, spoken,
    parts: plan.map(part => part.text), stressed: plan.findIndex(part => part.stressed),
    voiceSyllables,
    syllableText: practiceGroups(word, plan).map(g => g.tiles.map(s => s.spoken).join("-")).join(" - "),
  };
}

/** Shuffle by a seed (mulberry32), so a test can pin it and every talk can differ. */
function shuffled<T>(list: T[], seed: number): T[] {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * All words to practise in this talk, in order: the book's words first (as given, at most
 * `bookLimit`), then the starter words shuffled by `seed`. No duplicates, no swear words,
 * nothing shorter than three letters.
 */
export function practicePool(language: Language, bookWords: string[] = [], seed = 0, bookLimit = 8, bookStress?: ReadonlyMap<string, number>): PracticeWord[] {
  const seen = new Set<string>();
  const out: PracticeWord[] = [];
  const add = (raw: string, overrides?: ReadonlyMap<string, number>) => {
    const bare = raw.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    // A capital from the start of a sentence is not part of the word (names never reach the list).
    const word = /^\p{Lu}\p{Ll}/u.test(bare) ? bare[0].toLocaleLowerCase(language) + bare.slice(1) : bare;
    const key = plainWord(word);
    if ([...key].length < 3 || seen.has(key) || isProfane(word)) return false;
    seen.add(key);
    out.push(practiceWord(word, language, overrides));
    return true;
  };
  let fromBook = 0;
  for (const word of bookWords) if (fromBook < bookLimit && add(word, bookStress)) fromBook++;
  for (const word of shuffled(STARTER_WORDS[language], seed)) add(word);
  return out;
}

/** The words of round `round` (0, 1, …): the next ROUND_SIZE of the pool, wrapping around. */
export function pickRound(pool: PracticeWord[], round: number, size = ROUND_SIZE): PracticeWord[] {
  if (!pool.length) return [];
  const count = Math.min(size, pool.length);
  const start = (round * size) % pool.length;
  return Array.from({ length: count }, (_, i) => pool[(start + i) % pool.length]);
}

export interface PracticeState {
  words: PracticeWord[];
  /** The word being practised. */
  index: number;
  /** Misses on the current word. */
  tries: number;
  correct: number;
  results: ("said" | "missed")[];
  /** Which round this is (0 first), for the next pickRound. */
  round: number;
}

export function startPractice(pool: PracticeWord[], round = 0): PracticeState | null {
  const words = pickRound(pool, round);
  return words.length ? { words, index: 0, tries: 0, correct: 0, results: [], round } : null;
}

/**
 * correct: said right, next word. retry: missed once, hear it by syllables. moveOn: missed
 * MAX_TRIES times, next word. again: nothing heard, the word once more (not a miss).
 */
export type PracticeOutcome = "correct" | "retry" | "moveOn" | "again";

export function practiceStep(state: PracticeState, hearing: WordHearing): { state: PracticeState; outcome: PracticeOutcome; finished: boolean } {
  if (hearing === "silent") return { state, outcome: "again", finished: false };
  if (hearing === "other" && state.tries + 1 < MAX_TRIES) return { state: { ...state, tries: state.tries + 1 }, outcome: "retry", finished: false };
  const said = hearing === "said";
  const next: PracticeState = {
    ...state, index: state.index + 1, tries: 0,
    correct: state.correct + (said ? 1 : 0), results: [...state.results, said ? "said" : "missed"],
  };
  return { state: next, outcome: said ? "correct" : "moveOn", finished: next.index >= state.words.length };
}

/**
 * One piece of what Shyraq says: `text` is shown (karaoke), `voice` is what the voice gets, `mood`
 * how it sounds (a taught word has none: it stays plain and clear).
 */
export interface SpeechPart { text: string; voice?: string; slow?: boolean; syllables?: string[]; mood?: VoiceMood }

interface PracticeLines {
  button: string; chat: string; progress: (index: number, total: number) => string; heardWord: string;
  start: string; first: string; next: string; praise: string[]; almost: string; yourTurn: string;
  moveOn: string[]; silent: string; summary: (correct: number, total: number) => string;
  cheer: (correct: number, total: number) => string; more: string; backToChat: string;
}

export const practiceLines: Record<Language, PracticeLines> = {
  ru: {
    button: "Тренируем слова", chat: "Поболтаем", progress: (i, n) => `Слово ${i} из ${n}`, heardWord: "Повтори слово",
    start: "Давай потренируем слова! Я скажу слово, а ты повтори.", first: "Первое слово:", next: "Следующее слово:",
    praise: ["Молодец!", "Отлично, правильно!", "Здорово получилось!", "Вот это да, точно!"],
    almost: "Почти! Послушай по слогам:", yourTurn: "Теперь ты!",
    moveOn: ["Ничего, это слово трудное.", "Не страшно, вернёмся к нему потом."],
    silent: "Я не расслышал. Послушай ещё раз:",
    summary: (c, n) => `Готово! Правильно ${c} из ${n}.`,
    cheer: (c, n) => c === n ? "Все слова правильно, ты супер!" : c >= n - 2 ? "Очень хорошо!" : "Хорошая тренировка!",
    more: "Скажи «ещё», и потренируем ещё, или давай просто поболтаем!",
    backToChat: "Хорошо, давай поболтаем!",
  },
  kk: {
    button: "Сөз үйренейік", chat: "Сөйлесейік", progress: (i, n) => `${n} сөздің ${i}-сөзі`, heardWord: "Сөзді қайтала",
    start: "Сөз үйренейік! Мен сөзді айтамын, сен қайтала.", first: "Бірінші сөз:", next: "Келесі сөз:",
    praise: ["Жарайсың!", "Керемет, дұп-дұрыс!", "Тамаша айттың!", "Міне, дәл солай!"],
    almost: "Кішкене қалды! Буынға бөліп тыңда:", yourTurn: "Енді сен!",
    moveOn: ["Ештеңе етпейді, бұл сөз қиын.", "Жарайды, бұған кейін ораламыз."],
    silent: "Естімей қалдым. Қайтадан тыңда:",
    summary: (c, n) => `Болды! ${n} сөзден ${c} сөзді дұрыс айттың.`,
    cheer: (c, n) => c === n ? "Барлығы дұрыс, сен кереметсің!" : c >= n - 2 ? "Өте жақсы!" : "Жақсы жаттығу болды!",
    more: "«Тағы» десең, тағы жаттығамыз, әлде жай сөйлесейік!",
    backToChat: "Жарайды, сөйлесейік!",
  },
  en: {
    button: "Practise words", chat: "Let's chat", progress: (i, n) => `Word ${i} of ${n}`, heardWord: "Say the word",
    start: "Let's practise words! I'll say a word, and you say it after me.", first: "First word:", next: "Next word:",
    praise: ["Well done!", "Great, that's right!", "Super, you got it!", "Yes, exactly!"],
    almost: "Almost! Listen to it in parts:", yourTurn: "Now you!",
    moveOn: ["That's okay, it's a tricky one.", "No problem, we'll come back to it."],
    silent: "I didn't hear you. Listen again:",
    summary: (c, n) => `Round done! You got ${c} out of ${n} right.`,
    cheer: (c, n) => c === n ? "Every word right, you're a star!" : c >= n - 2 ? "Really good!" : "Good practice!",
    more: "Say \"more\" to play again, or let's just chat!",
    backToChat: "Okay, let's chat!",
  },
};

const slowWord = (word: PracticeWord): SpeechPart => ({ text: word.word, voice: word.spoken, slow: true });
// The bubble shows exactly the syllables the voice says, stress mark included.
const bySyllables = (word: PracticeWord): SpeechPart =>
  ({ text: word.syllableText, voice: word.spoken, slow: true, syllables: word.voiceSyllables });

/** What Shyraq says when a round starts. */
export function practiceIntro(language: Language, state: PracticeState): SpeechPart[] {
  const lines = practiceLines[language];
  return [{ text: lines.start, mood: "cheerful" }, { text: lines.first, mood: "cheerful" }, slowWord(state.words[state.index])];
}

/**
 * What Shyraq says after a step: praise or comfort, then the next word, or the summary when the
 * round is over. `before` is the state the step started from (the word just tried).
 */
export function practiceReply(language: Language, before: PracticeState, step: ReturnType<typeof practiceStep>): SpeechPart[] {
  const lines = practiceLines[language];
  const pick = (list: string[]) => list[(before.index + before.round * 3 + before.correct) % list.length];
  const tried = before.words[before.index];
  if (step.outcome === "again") return [{ text: lines.silent, mood: "gentle" }, slowWord(tried)];
  if (step.outcome === "retry") return [{ text: lines.almost, mood: "gentle" }, bySyllables(tried), { text: lines.yourTurn, mood: "cheerful" }];
  const opener: SpeechPart = step.outcome === "correct" ? { text: pick(lines.praise), mood: "proud" } : { text: pick(lines.moveOn), mood: "gentle" };
  if (step.finished) {
    const { correct, words } = step.state;
    return [opener, { text: lines.summary(correct, words.length) + " " + lines.cheer(correct, words.length), mood: "proud" }, { text: lines.more, mood: "cheerful" }];
  }
  return [opener, { text: lines.next, mood: "curious" }, slowWord(step.state.words[step.state.index])];
}

/** Lower case, ё → е, punctuation gone: what the recogniser wrote, as compared. */
const fold = (text: string) => String(text ?? "").toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}\p{M}\s'-]+/gu, " ").replace(/\s+/gu, " ").trim();

// "Words" must be in the request: «у меня тренировка по футболу» is chat, not a word game.
const PRACTICE: Record<Language, RegExp> = {
  ru: /((по)?трениру\S*( в)? слов|потренир\S* слов|тренировк\S* слов|поучим слова|учить слова|поиграем в слова|играть в слова|давай потренируем(ся)?$)/u,
  kk: /(сөз үйрен|сөздерді үйрен|сөз жаттығ|сөздерді жаттығ|сөз ойна|сөзбен ойна)/u,
  en: /(practi[cs]e (some |the |my )?words|let'?s practi[cs]e$|train(ing)? words|word game|learn (some )?words|play with words)/u,
};
const STOP: Record<Language, RegExp> = {
  ru: /(хватит|стоп(?!\p{L})|не хочу|давай (поговорим|поболтаем)|поболтаем|закончим|надоело)/u,
  kk: /(болды(?!\p{L})|жетеді|тоқта|сөйлесейік|қаламаймын|шаршадым)/u,
  en: /((?<!\p{L})stop(?!\p{L})|enough|no more|let'?s (talk|chat)|i'?m done|don'?t want)/u,
};
const MORE: Record<Language, RegExp> = {
  ru: /(^(да|ага|давай|хочу|конечно|угу)(?!\p{L})|(?<!\p{L})ещ[её](?!\p{L}))/u,
  kk: /((?<!\p{L})тағы(?!\p{L})|^(иә|ия|әрине|жарайды|келісемін|қалаймын)(?!\p{L}))/u,
  en: /((?<!\p{L})(more|again|another)(?!\p{L})|^(yes|yeah|yep|sure|ok|okay)(?!\p{L}))/u,
};

/** The child asks to practise words. */
export function wantsPractice(text: string, language: Language): boolean {
  return PRACTICE[language].test(fold(text));
}
/** The child wants to stop the word game ("хватит", "давай поболтаем"). */
export function wantsToStop(text: string, language: Language): boolean {
  return STOP[language].test(fold(text));
}
/** After a round: "ещё", "да", "давай" start another one. */
export function wantsMore(text: string, language: Language): boolean {
  const said = fold(text);
  return !wantsToStop(said, language) && !/^(нет|неа|жоқ|no|nope)(?!\p{L})/u.test(said) && MORE[language].test(said);
}
