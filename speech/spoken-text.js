/**
 * spoken-text.js — text made ready for Shyraq's voice.
 *
 *  - voiceLanguage(): which native voice says a line. A Russian or Kazakh line must never reach the
 *    English voice (it reads Cyrillic with an English accent), so Cyrillic text asked for in
 *    English goes to the Kazakh voice when it has Kazakh letters and to the Russian one otherwise.
 *  - spellNumbers(): digits written out in the line's own language ("5" is «пять», «бес», "five"),
 *    so a voice never reads a number in another language. Numbers glued to a suffix ("5-й",
 *    "3-ші", "1st") and numbers above 9999 are left as written: their form depends on grammar.
 *
 * Kazakh text is never respelled with Russian letters here; only the Russian Piper voice folds
 * Kazakh letters (guide-voice.js speakable), because it has no sounds for them.
 *
 * Pure, covered by test/voice.test.js.
 */

const KAZAKH_LETTERS = /[әғқңөұүһі]/iu;
const CYRILLIC = /\p{Script=Cyrillic}/gu;
const LATIN = /\p{Script=Latin}/gu;

function voiceLanguage(language, text) {
  if (language !== "en") return language;
  const cyrillic = (String(text).match(CYRILLIC) ?? []).length;
  const latin = (String(text).match(LATIN) ?? []).length;
  if (cyrillic <= latin) return language;
  return KAZAKH_LETTERS.test(text) ? "kk" : "ru";
}

const RU = {
  ones: ["ноль", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять", "десять", "одиннадцать", "двенадцать",
    "тринадцать", "четырнадцать", "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать"],
  tens: ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"],
  hundreds: ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"],
};

function russian(n) {
  if (n < 20) return RU.ones[n];
  if (n < 100) return [RU.tens[Math.floor(n / 10)], n % 10 ? RU.ones[n % 10] : ""].filter(Boolean).join(" ");
  if (n < 1000) return [RU.hundreds[Math.floor(n / 100)], n % 100 ? russian(n % 100) : ""].filter(Boolean).join(" ");
  const thousands = Math.floor(n / 1000);
  // одна тысяча, две тысячи, пять тысяч.
  const head = thousands === 1 ? "тысяча" : thousands === 2 ? "две тысячи" : thousands < 5 ? `${RU.ones[thousands]} тысячи` : `${RU.ones[thousands]} тысяч`;
  return [head, n % 1000 ? russian(n % 1000) : ""].filter(Boolean).join(" ");
}

const KK = {
  ones: ["нөл", "бір", "екі", "үш", "төрт", "бес", "алты", "жеті", "сегіз", "тоғыз"],
  tens: ["", "он", "жиырма", "отыз", "қырық", "елу", "алпыс", "жетпіс", "сексен", "тоқсан"],
};

function kazakh(n) {
  if (n < 10) return KK.ones[n];
  if (n < 100) return [KK.tens[Math.floor(n / 10)], n % 10 ? KK.ones[n % 10] : ""].filter(Boolean).join(" ");
  if (n < 1000) {
    const h = Math.floor(n / 100);
    return [h === 1 ? "жүз" : `${KK.ones[h]} жүз`, n % 100 ? kazakh(n % 100) : ""].filter(Boolean).join(" ");
  }
  const t = Math.floor(n / 1000);
  return [t === 1 ? "мың" : `${KK.ones[t]} мың`, n % 1000 ? kazakh(n % 1000) : ""].filter(Boolean).join(" ");
}

const EN = {
  ones: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen",
    "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"],
  tens: ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"],
};

function english(n) {
  if (n < 20) return EN.ones[n];
  if (n < 100) return EN.tens[Math.floor(n / 10)] + (n % 10 ? "-" + EN.ones[n % 10] : "");
  if (n < 1000) return `${EN.ones[Math.floor(n / 100)]} hundred` + (n % 100 ? " and " + english(n % 100) : "");
  return `${EN.ones[Math.floor(n / 1000)]} thousand` + (n % 1000 ? (n % 1000 < 100 ? " and " : " ") + english(n % 1000) : "");
}

const SPELL = { ru: russian, kk: kazakh, en: english };

/** Whole numbers 0 to 9999 standing alone, written out in `language`. */
function spellNumbers(language, text) {
  const spell = SPELL[language];
  if (!spell) return text;
  // Not part of a longer number, a decimal, a time, or a word with a suffix ("5-й", "1st").
  return String(text).replace(/(?<![\p{L}\p{N}.,:-])\d{1,4}(?![\p{L}\p{N}]|[.,:]\d|-\p{L})/gu, digits => spell(Number(digits)));
}

module.exports = { voiceLanguage, spellNumbers };
