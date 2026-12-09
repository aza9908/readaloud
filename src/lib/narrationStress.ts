/**
 * narrationStress.ts — Russian stress for Shyraq's page narration (philologist review,
 * 2026-12-09: «не все ударения верные при озвучке»).
 *
 * The voice (ElevenLabs Multilingual v2) places Russian stress itself and mostly gets it right,
 * but it guesses on homographs (до́ма / дома́, реки́ / ре́ки), on rare tale words (по́тчует,
 * о́ткуп) and on foreign names (Нозибе́ле). A combining acute (U+0301) after the stressed vowel
 * decides it. The mark goes ONLY into the text sent to the voice, never into the page.
 *
 * Where the stress comes from, first match wins:
 *   1. the book's own overrides (seed `stress`, for a homograph whose meaning the context decides),
 *   2. NARRATION_STRESS below: homographs with one reading in our books, tale words, names,
 *   3. pronunciation.ts: its dictionary and its safe suffix rules.
 * Anything else goes as written and the voice decides.
 *
 * Kazakh and English text goes as written: the Kazakh voice (eleven_v3) is not verified to honour
 * the mark, and native Kazakh stress is regular (last syllable). Kazakh loanwords with another
 * stress live in pronunciation.ts KK_DICTIONARY for the syllable cards.
 *
 * Pure; test/narrationStress.test.mjs checks that every Russian homograph and name in the
 * library has a stress here or in its book.
 */
import { ACUTE, stressOf } from "./pronunciation";
import type { Language } from "./types";

/**
 * Russian homographs: words whose stress depends on meaning. A library word on this list must
 * have a stress in NARRATION_STRESS (one reading everywhere in our books) or in its book's
 * `stress` (the reading of that text). Folded: lower case, ё as е.
 */
export const RU_HOMOGRAPHS = [
  "замок", "мука", "атлас", "белки", "стрелки", "полки", "кружки", "дорогой", "дорогою", "сорока", "хлопок",
  "ирис", "орган", "пропасть", "уже", "стоит", "плачу", "парить", "засыпать", "насыпать", "отрезать", "мою",
  "узнаю", "кругом", "руки", "ноги", "воды", "горы", "головы", "стены", "реки", "доски", "окна", "письма",
  "слова", "дома", "леса", "поля", "моря", "глаза", "берега", "сосны", "травы", "земли", "сестры", "писать",
  "пила", "села", "пары", "ели", "пора", "хаос", "дороги", "души", "пасти", "косы", "ворота", "угли", "духи",
  "горе", "мели", "крылья", "части", "трубы", "норы", "бороды", "вести", "носите", "занят", "видение",
];

/**
 * Stress for narration. Homographs listed here have one reading in every book that uses them
 * (checked by hand, 2026-12-09); a book where another reading is meant overrides it in the seed.
 */
const NARRATION_STRESS = [
  // Homographs, the reading our books use.
  "уже́", "стои́т", "ру́ки", "но́ги", "до́ма", "ле́са", "мо́ря", "глаза́", "земли́", "доро́ги",
  // Names.
  "Ана́нси", "Нья́ме", "Ани́та", "Ани́те", "Ани́той", "Ани́ту", "Ани́ты", "Нге́де", "Гинги́ле", "Нозибе́ле",
  "Симбегва́йр", "Рахи́м", "Рахи́ма", "Рахи́му", "Трезо́р", "Ма́ша", "Ма́шенька", "Ма́ши", "Ма́шу", "Ря́ба", "За́ма",
  "Жу́чка", "Жу́чкой", "Жу́чку", "То́ма", "Коро́ва", "Соба́ка", "Соба́ке",
  // Tale and classic words the voice tends to misplace.
  "медоука́зчик", "медоука́зчику", "медоука́зчика", "смоко́внице", "ака́ции", "бородаво́чников", "антило́п",
  "хво́рост", "за́светло", "амба́ру", "сусе́кам", "окро́шку", "жура́вль", "кувши́н", "кувши́на", "по́тчует",
  "стря́пала", "ку́мушка", "благогове́я", "благогове́л", "черногру́дый", "о́ткуп", "о́ткупа", "простофи́ля",
  "душегре́йке", "ки́чка", "царедво́рцев", "влады́чицей", "влады́чицею", "Окия́не", "белены́", "избу́", "коры́то",
  "коры́те", "не́вод", "не́водом", "ста́рче", "земля́нке", "земля́нки", "откупа́лась", "пу́ще", "взду́рилась",
  "столбово́ю", "дворя́нкой", "дворя́нкою", "чупру́н", "пря́ником", "пала́ты", "пала́тах", "взаше́и", "подело́м",
  "неве́жа", "ко́роб", "ко́роба", "пирожко́в", "пирожо́к", "пирожка́ми", "обессу́дь", "ла́вку", "поро́г", "приго́жий",
  "звони́т", "краси́вее", "то́рты", "щаве́ль", "кварта́л", "догово́р", "катало́г",
  "хи́жина", "хи́жины", "хи́жине", "смерка́ться", "ожере́лье", "заго́не",
];

const VOWELS = "аеёиоуыэюя";
/** Folded key: lower case, ё as е, no acute. */
export const stressKey = (word: string) => word.toLowerCase().replace(/́/gu, "").replace(/ё/gu, "е");

/** Letter index of the stressed vowel in a stressed spelling («до́ма» → 1), or -1. */
function stressedLetter(stressed: string): number {
  const at = stressed.indexOf(ACUTE);
  if (at > 0) return at - 1;
  return stressed.toLowerCase().indexOf("ё");
}

function table(entries: Iterable<[string, string]>) {
  const map = new Map<string, number>();
  for (const [key, stressed] of entries) {
    const letter = stressedLetter(stressed);
    if (letter >= 0) map.set(stressKey(key), letter);
  }
  return map;
}
const NARRATION = table(NARRATION_STRESS.map(entry => [entry, entry]));

export type BookStress = Record<string, string>;

/** The book's own overrides as a lookup: folded word → stressed letter. */
export function bookStressTable(stress: BookStress | undefined): ReadonlyMap<string, number> {
  return table(Object.entries(stress ?? {}));
}

const vowelCount = (word: string) => [...word.toLowerCase()].filter(ch => VOWELS.includes(ch)).length;

/**
 * The stressed letter of a Russian word for narration, or -1 when it is left to the voice
 * (one vowel, ё, or simply unknown).
 */
export function narrationStressOf(word: string, overrides: ReadonlyMap<string, number> = new Map()): number {
  if (vowelCount(word) < 2 || /ё/iu.test(word)) return -1;
  const key = stressKey(word);
  const own = overrides.get(key) ?? NARRATION.get(key);
  if (own !== undefined && own < word.length && VOWELS.includes(word[own].toLowerCase())) return own;
  const known = stressOf(word, "ru");
  if ((known.source === "dictionary" || known.source === "rule") && known.letters.length === 1) return known.letters[0];
  return -1;
}

/** Is the stress of this word decided (by the book, this table, the dictionary, a rule, ё, or one vowel)? */
export function stressDecided(word: string, overrides: ReadonlyMap<string, number> = new Map()): boolean {
  return vowelCount(word) < 2 || /ё/iu.test(word) || narrationStressOf(word, overrides) >= 0;
}

/** Text for the voice: Russian words get U+0301 after the stressed vowel; other languages pass through. */
export function narrationText(text: string, language: Language, overrides: ReadonlyMap<string, number> = new Map()): string {
  if (language !== "ru") return text;
  const mark = (word: string, letters: number[]) => [...word].map((ch, i) => letters.includes(i) ? ch + ACUTE : ch).join("");
  return text.replace(/[А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)*/gu, token => {
    // A hyphenated dictionary entry (жи́ли-бы́ли) carries a stress for each part.
    if (token.includes("-") && !overrides.has(stressKey(token))) {
      const whole = stressOf(token, "ru");
      if (whole.source === "dictionary") return mark(token, whole.letters.filter(i => token[i].toLowerCase() !== "ё"));
    }
    return token.split("-").map(part => {
      const letter = narrationStressOf(part, overrides);
      return letter < 0 ? part : mark(part, [letter]);
    }).join("-");
  });
}
