/**
 * pronunciation.ts — how Shyraq says a warm-up word when he teaches it: slowly, syllable by
 * syllable, and with the stress where a child can see and hear it.
 *
 * Pilot testers said the warm-up words went by too fast and the stress was unclear. So:
 *  - teachingSyllables(): the syllables played one by one (and shown on the card). Russian keeps
 *    the school rule of trickyWords.ts (one vowel per syllable, й ь ъ stay with the syllable
 *    before); Kazakh and English use the splitters of phonetics.ts (Kazakh у, six syllable shapes).
 *  - stressOf(): which letter carries the stress. Russian: ё always; else a small dictionary of
 *    book words; else a few suffix rules that do not fail (-ание, -тель, -чик …); else unknown,
 *    and then nothing is shown and the voice places the stress itself. A wrong stress taught on
 *    purpose would be worse than none. Every starter word of the word game has an entry.
 *    Kazakh: the last syllable, the language's default, except reviewed verbs with an unstressed
 *    personal ending and loanwords that keep their own stress (маши́на, авто́бус).
 *    English: unknown (spelling does not tell).
 *  - spokenWord(): the text sent to the voice. Russian gets a combining acute (U+0301) after the
 *    stressed vowel, which ElevenLabs Multilingual v2 honours; Kazakh and English go as written.
 *
 * Pure and deterministic, covered by test/pronunciation.test.mjs.
 */
import { kazakhVerbVowel } from "../../speech/kk-stress.mjs";
import { syllables as schoolSyllables } from "./trickyWords";
import { syllables as phoneticSyllables } from "./phonetics";
import type { Language } from "./types";

export const ACUTE = "́";
const RU_VOWELS = "аеёиоуыэюя";
const KK_VOWELS = "аәеёиоөұүыіэюяу";

/**
 * Stress in words of the starter books and common tale words, written with an acute.
 * Keep it to words whose stress is certain; a doubt stays out (the voice decides then).
 */
const RU_DICTIONARY = [
  "тёмно-си́няя", "прокля́тою",
  "перепры́гнул", "захоте́лось", "заслу́шался", "наскребла́", "покати́лся", "послу́шала", "попроси́ла", "жи́ли-бы́ли",
  "замеси́ла", "положи́ла", "лиси́чка-сестри́чка", "за́йчик-побега́йчик", "лягу́шка-кваку́шка", "мы́шка-нору́шка", "посели́ться",
  "постро́или", "прискака́ла", "постуча́лся", "развали́лся", "теремо́чке", "ба́бушкиного", "заблуди́лась", "подру́жками",
  "послы́шался", "собира́лся", "поста́вила", "пирожка́ми", "уви́дела", "зала́яли", "больша́я-пребольша́я", "тя́нет-потя́нет",
  "тя́нут-потя́нут", "ухвати́лась", "ма́леньким", "потяну́ли", "вы́тянули", "качну́лась", "вы́тянуть", "посади́л",
  "колобо́к", "колобка́", "колобку́", "стари́к", "стару́ха", "старика́", "стару́хой", "старику́", "у́тром", "окно́", "лиса́",
  "медве́дь", "во́лк", "за́яц", "де́душка", "ба́бушка", "вну́чка", "жу́чка", "ко́шка", "мы́шка", "ре́пка", "ре́пку",
  "пребольша́я", "больша́я", "теремо́к", "пла́вание", "ма́ма", "па́па", "ле́с", "доро́жка", "доро́жке", "дереве́нька", "ры́бка", "мо́ре", "сказа́л",
  "сказа́ла", "сказа́ли", "отве́тил", "отве́тила", "спроси́л", "спроси́ла", "пошёл", "пошла́", "побежа́л", "побежа́ла",
  "прибежа́л", "прибежа́ла", "позва́л", "позвала́", "прочита́л", "прочита́ла", "краси́вый", "краси́вая", "весёлый",
  "ма́ленький", "ма́ленькая", "хоро́ший", "хоро́шая", "интере́сно", "давны́м-давно́", "одна́жды", "сего́дня",
  "огонёк", "кни́га", "кни́жка", "чита́ть", "чита́ем", "сло́во", "корзи́нка", "коро́ва", "ма́йка",
  "дере́вня", "дере́вню", "ска́зка", "ска́зку", "ло́шадь", "соба́ка", "пету́х", "ку́рочка", "яи́чко", "золото́е", "мы́шка",
  // Every starter word of the word game (wordPractice.ts STARTER_WORDS), so none is left to a rule or to the voice.
  "маши́на", "рома́шка", "ба́бочка", "я́блоко", "мали́на", "конфе́та", "раке́та", "самолёт", "черепа́ха", "лиси́чка", "за́йчик",
  "соро́ка", "со́лнышко", "кора́блик", "доро́га", "каранда́ш", "пирожо́к", "капу́ста", "морко́вка", "бараба́н", "лопа́та",
  "игру́шка", "ули́тка", "поду́шка", "каче́ли", "снегови́к", "ёлочка", "кузне́чик", "мя́чик", "таре́лка", "котёнок", "ра́дуга",
];

/**
 * Kazakh words whose stress is NOT on the last syllable: loanwords that keep their Russian stress.
 */
const KK_DICTIONARY = [
  "маши́на", "авто́бус", "компью́тер", "му́зыка", "ра́дио", "ро́бот", "до́ктор", "тра́ктор", "плане́та", "раке́та", "ка́мера",
  "ко́смос", "фо́то", "ви́део", "пиани́но", "те́ннис", "во́лейбол", "ба́скетбол", "ки́ло", "ме́тро",
];

/** Folded key (lower case, ё → е, no acute) → letter index of the stressed vowel in each hyphen part. */
function stressMap(entries: string[]) {
  const map = new Map<string, number[]>();
  for (const entry of entries) {
    const parts = entry.split("-");
    const key = parts.map(part => part.replace(/́/gu, "")).join("-").replace(/ё/gu, "е");
    map.set(key, parts.map(part => {
      const at = part.indexOf(ACUTE);
      if (at > 0) return at - 1;
      return part.indexOf("ё");
    }));
  }
  return map;
}
const dictionary = stressMap(RU_DICTIONARY);
const kkDictionary = stressMap(KK_DICTIONARY);

/** Letter indexes of a dictionary entry placed on the word as given (hyphen parts counted). */
function fromDictionary(word: string, known: number[] | undefined): number[] | undefined {
  if (!known || !known.every(index => index >= 0)) return undefined;
  let offset = 0;
  const letters: number[] = [];
  word.split("-").forEach((part, i) => { letters.push(offset + known[i]); offset += part.length + 1; });
  return letters;
}

export type StressSource = "dictionary" | "yo" | "rule" | "single" | "default";
export interface Stress {
  /** Letter indexes (into the word as given) of stressed vowels: one per hyphen part that has one. */
  letters: number[];
  source: StressSource;
}

const isVowel = (ch: string, language: Language) => (language === "kk" ? KK_VOWELS : RU_VOWELS).includes(ch.toLowerCase());

/** Russian suffix rules that hold for practically every word that ends so. */
// Each pattern matches the stressed vowel itself. Rules that fail on common words were left out
// on purpose (-ировать: маршировать; -очка: кусочка; -ечка: овечка).
const RU_RULES: RegExp[] = [
  /[ае](?=ние$|ния$|нию$|нием$|нии$)/u,                    // внима́ние, чте́ние, зда́ние
  /[аеиоуыэюя](?=тель$|теля$|телю$|телем$|тели$|телей$)/u, // учи́тель, писа́тель
  /[аеиоуыэюя](?:[йь]|[бвгджзклмнпрстфх]ь)?(?=чик$|чика$|чику$|чики$|щик$|щика$)/u, // ма́льчик, за́йчик, я́щик
  /о(?=нок$|нка$|нку$)/u,                                  // медвежо́нок, волчо́нка
];
/** Words the rules above would get wrong. */
const RU_EXCEPTIONS = new Set(["двигатель", "двигателя", "двигателю", "двигатели"]);

function russianPart(part: string, offset: number): { letter: number; source: StressSource } | undefined {
  const lower = part.toLowerCase();
  const yo = lower.indexOf("ё");
  if (yo >= 0) return { letter: offset + yo, source: "yo" };
  const vowels = [...lower].map((ch, i) => RU_VOWELS.includes(ch) ? i : -1).filter(i => i >= 0);
  if (vowels.length === 1) return { letter: offset + vowels[0], source: "single" };
  if (!vowels.length || RU_EXCEPTIONS.has(lower)) return undefined;
  for (const pattern of RU_RULES) {
    const match = pattern.exec(lower);
    if (match?.index !== undefined && vowels.includes(match.index)) return { letter: offset + match.index, source: "rule" };
  }
  return undefined;
}

/** Where the stress falls in a word, or no letters when it is not known for sure. */
export function stressOf(word: string, language: Language): Stress {
  if (language === "en") return { letters: [], source: "default" };
  if (language === "kk") {
    const verb = kazakhVerbVowel(word);
    if (verb !== undefined) return { letters: [verb], source: "dictionary" };
    const loan = fromDictionary(word, kkDictionary.get(word.toLowerCase().replace(/ё/gu, "е")));
    if (loan) return { letters: loan, source: "dictionary" };
    // Kazakh: the last syllable. Its vowel is the last vowel letter (у only after a consonant).
    const letters: number[] = [];
    let offset = 0;
    for (const part of word.split("-")) {
      const chars = [...part.toLowerCase()];
      for (let i = chars.length - 1; i >= 0; i--) {
        const ch = chars[i];
        // у is a vowel after a consonant (оқу) and a consonant after a vowel (тау).
        const vowel = ch === "у" ? i > 0 && !"аәеёиоөұүыіэюя".includes(chars[i - 1]) : isVowel(ch, "kk");
        if (vowel) { letters.push(offset + i); break; }
      }
      offset += part.length + 1;
    }
    return { letters, source: "default" };
  }
  const key = word.toLowerCase().replace(/ё/gu, "е");
  const known = fromDictionary(word, dictionary.get(key));
  if (known) return { letters: known, source: "dictionary" };
  const letters: number[] = [];
  let source: StressSource = "single";
  let offset = 0;
  for (const part of word.split("-")) {
    const found = russianPart(part, offset);
    offset += part.length + 1;
    if (!found) return { letters: [], source: "default" };
    letters.push(found.letter);
    if (found.source !== "single") source = found.source;
  }
  return { letters, source };
}

/** Is this stress certain enough to show in colour and to send to the voice? */
export function stressIsShown(stress: Stress): boolean {
  return stress.letters.length > 0;
}

/**
 * The text the voice is asked to say. Russian: an acute after each stressed vowel of a word
 * with more than one syllable (the voice already knows how to stress a one-syllable word).
 */
export function spokenWord(word: string, language: Language, stress = stressOf(word, language)): string {
  if (language !== "ru" || !stress.letters.length || stress.source === "single") return word;
  const chars = [...word];
  return chars.map((ch, i) => stress.letters.includes(i) && ch.toLowerCase() !== "ё" ? ch + ACUTE : ch).join("");
}

/** Map syllables computed on a lower-cased form back onto the word's own letters (capital first letter kept). */
function onWord(word: string, parts: string[]): string[] {
  const out: string[] = [];
  let at = 0;
  for (const part of parts) {
    const length = [...part.replace(/-$/u, "")].length;
    out.push([...word].slice(at, at + length).join(""));
    at += length + (part.endsWith("-") ? 1 : 0);
  }
  return out.filter(Boolean);
}

/**
 * The syllables of a word for teaching, without hyphens: "корзинка" → кор·зин·ка,
 * "бүркітші" → бүр·кіт·ші, "жили-были" → жи·ли·бы·ли.
 */
export function teachingSyllables(word: string, language: Language): string[] {
  const clean = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
  if (!clean) return [];
  if (language === "ru") return clean.split(/[-‐‑]+/u).filter(Boolean).flatMap(part => schoolSyllables(part, "ru"));
  if (/[^\p{L}-]/u.test(clean)) return [clean];
  return onWord(clean, phoneticSyllables(clean, language));
}

/** Each syllable with the stressed one marked (for the card), and as it is sent to the voice. */
export function syllablePlan(word: string, language: Language, stress = stressOf(word, language)): { text: string; stressed: boolean; spoken: string }[] {
  const parts = teachingSyllables(word, language);
  // Letter offsets of each syllable inside the word (hyphens skipped).
  const plan: { text: string; stressed: boolean; spoken: string }[] = [];
  let at = 0;
  const chars = [...word];
  for (const text of parts) {
    while (at < chars.length && /[-‐‑]/u.test(chars[at])) at++;
    const start = at;
    at += [...text].length;
    const stressedAt = stress.letters.find(index => index >= start && index < at);
    const stressed = stressedAt !== undefined && parts.length > 1;
    // Russian syllables carry their acute so a stressed syllable said alone sounds stressed.
    const spoken = stressed && language === "ru" && chars[stressedAt!].toLowerCase() !== "ё"
      ? [...text].map((ch, i) => start + i === stressedAt ? ch + ACUTE : ch).join("") : text;
    plan.push({ text, stressed, spoken: spoken.toLowerCase() });
  }
  return plan;
}
