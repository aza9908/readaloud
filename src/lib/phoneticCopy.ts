/**
 * phoneticCopy.ts — the words a parent reads in «Фонетический разбор».
 *
 * For every difficulty tag of phonetics.ts: a name a non-linguist understands, how it fits
 * into the summary sentence «Чаще всего трудности в словах …», and one practice tip that a
 * parent can do with a beginning reader today. The parent section is Russian (like the whole
 * dashboard), whatever language the child reads in; the examples inside a tip are in the
 * language of the book.
 */
import type { PatternTag } from "./phonetics";

export interface PatternCopy {
  /** Card heading. */
  name: string;
  /** Completes «Чаще всего трудности в словах …». */
  inWords: string;
  /** One sentence: what to practise. */
  tip: string;
}

export const PATTERN_COPY: Record<PatternTag, PatternCopy> = {
  "ru-cluster3": {
    name: "Три и больше согласных подряд",
    inWords: "с тремя и более согласными подряд",
    tip: "Прочитайте трудное место отдельно, прибавляя по одной букве (в, вс, вст, вста), а потом всё слово целиком.",
  },
  "ru-cluster2": {
    name: "Две согласные подряд",
    inWords: "с двумя согласными подряд",
    tip: "Открывайте слово по слогам и просите читать согласные сразу вместе с гласной: «кры», а не «к», «р», «ы».",
  },
  "ru-hissing": {
    name: "Буквы ж, ш, щ, ч, ц",
    inWords: "с буквами ж, ш, щ, ч, ц",
    tip: "Читайте рядом слоги с похожими буквами (ша и ща, чу и цу, жи и ши), а потом слова с ними.",
  },
  "ru-sign": {
    name: "Мягкий и твёрдый знак",
    inWords: "с мягким или твёрдым знаком",
    tip: "Сравните вслух пары слов, где знак меняет чтение: мел и мель, угол и уголь, сел и съел.",
  },
  "ru-iotated": {
    name: "Я, ю, е, ё после гласной или знака",
    inWords: "с буквами я, ю, е, ё после гласной или знака",
    tip: "Покажите, что здесь буква читается как два звука с «й» в начале, и прочитайте по слогам: мо-я, по-ют, дру-зья.",
  },
  "ru-yo": {
    name: "Буква ё",
    inWords: "с буквой ё",
    tip: "Обращайте внимание на точки над ё и сравнивайте пары: мел и мёл, все и всё, небо и нёбо.",
  },
  "ru-j": {
    name: "Буква й",
    inWords: "с буквой й",
    tip: "Сравните пары, где и тянется, а й звучит коротко: мои и мой, твои и твой, сараи и сарай.",
  },
  "ru-rl": {
    name: "Звуки р и л",
    inWords: "со звуками р и л",
    tip: "Читайте вслух пары слов, которые различаются только этим звуком: рак и лак, рожки и ложки, игра и игла.",
  },
  "ru-long": {
    name: "Длинные слова",
    inWords: "из четырёх и более слогов",
    tip: "Прочитайте длинное слово по слогам, отхлопывая каждый, а затем ещё раз слитно.",
  },

  "kk-ә": {
    name: "Буква ә",
    inWords: "с буквой ә",
    tip: "Сравните вслух пары с а и ә: ал и әл, ар и әр, сан и сән.",
  },
  "kk-ө": {
    name: "Буква ө",
    inWords: "с буквой ө",
    tip: "Сравните вслух пары с о и ө: от и өт, ор и өр, тор и төр.",
  },
  "kk-ұ": {
    name: "Буква ұ",
    inWords: "с буквой ұ",
    tip: "Сравните вслух пары с ұ и ү: ұн и үн, тұр и түр, ұш и үш.",
  },
  "kk-ү": {
    name: "Буква ү",
    inWords: "с буквой ү",
    tip: "Сравните вслух пары с ү и ұ: үн и ұн, түр и тұр, үш и ұш.",
  },
  "kk-і": {
    name: "Буква і",
    inWords: "с буквой і",
    tip: "Сравните вслух пары с ы и і: тыс и тіс, сыз и сіз, ыс и іс.",
  },
  "kk-қ": {
    name: "Буква қ",
    inWords: "с буквой қ",
    tip: "Читайте пары, где қ звучит твёрдо, а к мягко: қол и көл, қыр и кір, қас и кес.",
  },
  "kk-ғ": {
    name: "Буква ғ",
    inWords: "с буквой ғ",
    tip: "Читайте слоги парами, чтобы услышать твёрдое ғ и мягкое г (ға и ге, ғы и гі), а потом слова: аға, тағы, егін, бүгін.",
  },
  "kk-ң": {
    name: "Буква ң",
    inWords: "с буквой ң",
    tip: "Сравните пары с н и ң (он и оң, мен и мең, тан и таң) и покажите, что на ң кончик языка остаётся внизу.",
  },
  "kk-һ": {
    name: "Буква һ",
    inWords: "с буквой һ",
    tip: "Прочитайте вместе слова с һ, которая звучит как лёгкий выдох: қаһарман, айдаһар, гауһар.",
  },
  "kk-mixed": {
    name: "Твёрдые и мягкие гласные в одном слове",
    inWords: "с твёрдыми и мягкими гласными вместе",
    tip: "Разделите слово на слоги и прочитайте каждый отдельно, отмечая, где слог звучит твёрдо, а где мягко: кі-тап, мұ-ға-лім.",
  },
  "kk-long": {
    name: "Длинные слова с окончаниями",
    inWords: "из четырёх и более слогов",
    tip: "Найдите в слове корень, прочитайте его, а потом добавляйте окончания по одному: бала, балалар, балаларға.",
  },

  "en-digraph": {
    name: "Две буквы, один звук: th, sh, ch, ph, wh, ck, ng",
    inWords: "с парами букв, которые читаются одним звуком (th, sh, ch, ph, wh, ck, ng)",
    tip: "Обведите в слове пару букв, которая читается одним звуком, и читайте её не разделяя: ship, thin, duck.",
  },
  "en-team": {
    name: "Пары гласных: ea, ee, oa, ai, ou, ow, oo",
    inWords: "с парами гласных (ea, ee, oa, ai, ou, ow, oo)",
    tip: "Подчеркните пару гласных и напомните, что вместе они дают один звук: rain, boat, moon, read.",
  },
  "en-silent-e": {
    name: "Немая e в конце слова",
    inWords: "с немой e на конце",
    tip: "Сравните пары, где немая e в конце меняет гласную: cap и cape, hop и hope, kit и kite.",
  },
  "en-r": {
    name: "Гласная перед r: ar, er, ir, or, ur",
    inWords: "с гласной перед r (ar, er, ir, or, ur)",
    tip: "Читайте гласную вместе с r как один звук и тренируйте слова группами: car, star, park, затем bird, girl, first.",
  },
  "en-silent": {
    name: "Буквы, которые не читаются: kn, wr, mb, gh",
    inWords: "с буквами, которые не читаются (kn, wr, mb, gh)",
    tip: "Зачеркните карандашом букву, которая не читается, и прочитайте слово ещё раз: knee, write, lamb, night.",
  },
  "en-cluster": {
    name: "Согласные подряд в начале или в конце слова",
    inWords: "с согласными подряд в начале или в конце",
    tip: "Читайте согласные слитно, без гласного между ними: сначала st, потом stop; сначала nd, потом hand.",
  },
};

/** «в 7 из 18» needs the right form of «слово». */
export function wordsForm(count: number, one: string, few: string, many: string): string {
  const tens = count % 100, ones = count % 10;
  if (ones === 1 && tens !== 11) return one;
  if (ones >= 2 && ones <= 4 && (tens < 10 || tens >= 20)) return few;
  return many;
}

/** «Чаще всего трудности в словах с буквой ё, с буквой й и из четырёх и более слогов.» */
export function summaryLine(tags: PatternTag[]): string {
  const parts = tags.slice(0, 3).map(tag => PATTERN_COPY[tag].inWords);
  if (!parts.length) return "";
  const list = parts.length === 1 ? parts[0] : parts.slice(0, -1).join(", ") + " и " + parts[parts.length - 1];
  return "Чаще всего трудности в словах " + list + ".";
}
