import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyzeWord, syllables, phoneticForm, PATTERN_TAGS, KAZAKH_HARMONY_PAIRS } from "../src/lib/phonetics.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GuideSettingsContext } from "../src/hooks/useGuidePreferences.ts";
import { WeeklyReport } from "../src/components/WeeklyReport.tsx";
import { ReaderSettingsCard } from "../src/components/ReaderSettingsCard.tsx";
import { FamilyReadingReport, SessionDetail } from "../src/components/FamilyReadingReport.tsx";
import { TiynExplainer } from "../src/components/TiynExplainer.tsx";
import { PATTERN_COPY, PATTERNS_BY_LANGUAGE, PHONETIC_REPORT, summaryLine } from "../src/lib/phoneticCopy.ts";
import {
  hardWordsOf, pagesRead, patternBaseline, readerBaseline, phoneticBreakdown, chanceOfAtLeast, PHONETIC_EVIDENCE,
} from "../src/lib/readingReport.ts";

// Every word in the tables below is a real word of the starter books, checked here, so the
// rules are tested on what children actually read.
const books = JSON.parse(readFileSync(new URL("../seed/books.full.json", import.meta.url), "utf8"));
const pagesOf = language => books.filter(book => book.language === language).flatMap(book => book.text.trim().split(/\n\s*\n/));
const vocabulary = Object.fromEntries(["ru", "kk", "en"].map(language =>
  [language, new Set(pagesOf(language).join(" ").split(/\s+/).map(phoneticForm).filter(Boolean))]));
const inBooks = (word, language) => assert.ok(vocabulary[language].has(word), `«${word}» is not in the ${language} seed books`);

// tag → [words that have it, words that do not]
const TAGS = {
  ru: {
    "ru-cluster3": [["вскоре", "встала", "открыла", "спросила", "наскребла", "втроём"], ["репка", "большой", "колобок"]],
    "ru-cluster2": [["репка", "дверь", "большой", "медведь", "зайчик-побегайчик"], ["колобок", "теремок", "румяный", "съела"]],
    "ru-hissing": [["жучка", "кошка", "ещё", "заяц", "однажды", "чуть"], ["репка", "колобок", "серый"]],
    "ru-sign": [["дверь", "большой", "съесть", "подъехал", "друзьями"], ["колобок", "зайчик-побегайчик"]],
    "ru-iotated": [["подъехал", "друзьями", "поёшь", "залаяли", "заяц", "свою", "надоело", "съела", "прощения"], ["ягоды", "меня", "ёлкой", "тебя"]],
    "ru-yo": [["ещё", "живёт", "пошёл", "ёлкой", "пенёк"], ["колобок", "меня"]],
    "ru-j": [["большой", "домой", "румяный", "зайчик-побегайчик"], ["заяц", "меня", "свою"]],
    "ru-rl": [["репка", "колобок", "лиса", "серый"], ["тесто", "носок", "заяц"]],
    "ru-long": [["покатился", "послышался", "захотелось", "бабушкиного", "большая-пребольшая"], ["бабушка", "колобок", "жили-были", "вскоре"]],
  },
  kk: {
    "kk-ә": [["әкесі", "мәселе", "сәбіз", "тәтті"], ["балалар", "кітап"]],
    "kk-ө": [["көрпе", "төмен", "өмір"], ["балалар", "қоян"]],
    "kk-ұ": [["тұлпар", "жұмбақ", "ұлы"], ["түлкі", "суық"]],
    "kk-ү": [["түлкі", "үлкен", "жүйрік"], ["тұлпар", "ауыл"]],
    "kk-і": [["кітап", "жігіт", "ізін"], ["балалар", "жылы"]],
    "kk-қ": [["қоян", "балық", "ақырын"], ["кітап", "кемпір"]],
    "kk-ғ": [["ғажап", "тағы", "ағаларын"], ["жігіт", "керек"]],
    "kk-ң": [["жаңа", "таңертең", "оның"], ["нанды", "орманнан"]],
    "kk-mixed": [["кітап", "кішкентай", "қызмет", "жерасты", "ақтөс", "қауіпке"], ["балалар", "түлкі", "кемпір", "айсұлу", "әкесі"]],
    "kk-long": [["дастарқандағы", "айырбастайды", "жолаушылар", "әңгімелерін"], ["балалар", "кішкентай", "бір-біріне"]],
  },
  en: {
    "en-digraph": [["three", "shelf", "reach", "when", "rocket", "among"], ["orange", "garden", "little"]],
    "en-team": [["dreamed", "sweet", "again", "found", "window", "moon"], ["idea", "ocean", "garden"]],
    "en-silent-e": [["cave", "smile", "whole", "little", "adventure"], ["three", "blue", "garden", "the"]],
    "en-r": [["garden", "under", "first", "morning", "turtle", "more"], ["very", "story", "orange", "tree", "coral"]],
    "en-silent": [["knew", "known", "climbed", "night", "bright"], ["ember", "laughed", "garden"]],
    "en-cluster": [["stream", "friends", "soft", "world", "three", "pinch"], ["they", "when", "books", "night", "garden", "little", "could", "bear"]],
  },
};

test("every difficulty tag is found in real words of the books, and only there", () => {
  for (const [language, tags] of Object.entries(TAGS)) {
    assert.deepEqual(Object.keys(tags).sort(), PATTERN_TAGS[language].filter(tag => tag !== "kk-һ").sort(), "a table row per tag");
    for (const [tag, [withTag, without]] of Object.entries(tags)) {
      for (const word of withTag) { inBooks(word, language); assert.ok(analyzeWord(word, language).tags.includes(tag), `${word} has ${tag}`); }
      for (const word of without) { inBooks(word, language); assert.ok(!analyzeWord(word, language).tags.includes(tag), `${word} has no ${tag}`); }
    }
  }
});

test("patterns the starter books happen not to contain work on other real words", () => {
  // The books have no word with һ, with й between vowels, or with ph / wr.
  assert.deepEqual(analyzeWord("қаһарман", "kk").tags, ["kk-қ", "kk-һ"]);
  assert.deepEqual(syllables("айдаһар", "kk"), ["ай", "да", "һар"]);
  assert.deepEqual(syllables("район", "ru"), ["ра", "йон"]);
  assert.ok(analyzeWord("elephant", "en").tags.includes("en-digraph"));
  assert.ok(analyzeWord("wrote", "en").tags.includes("en-silent"));
});

test("a tag points at the letters that carry it", () => {
  const letters = (word, language, tag) => {
    const { word: form, spans } = analyzeWord(word, language);
    return spans.filter(span => span.tag === tag).map(span => form.slice(span.start, span.end));
  };
  assert.deepEqual(letters("наскребла", "ru", "ru-cluster3"), ["скр"]);
  assert.deepEqual(letters("наскребла", "ru", "ru-cluster2"), ["бл"]);
  assert.deepEqual(letters("большой", "ru", "ru-cluster2"), ["льш"], "ь does not break a row of consonants");
  assert.deepEqual(letters("друзьями", "ru", "ru-iotated"), ["я"]);
  assert.deepEqual(letters("жили-были", "ru", "ru-rl"), ["л", "л"]);
  assert.deepEqual(letters("кішкентай", "kk", "kk-і"), ["і"]);
  assert.deepEqual(letters("кішкентай", "kk", "kk-mixed"), ["і", "е"], "the soft vowels of a word that also has hard ones");
  assert.deepEqual(letters("three", "en", "en-cluster"), ["thr"]);
  assert.deepEqual(letters("friends", "en", "en-cluster"), ["fr", "nd"], "the plural s is not part of the cluster");
  assert.deepEqual(letters("bright", "en", "en-silent"), ["gh"]);
  assert.deepEqual(letters("morning", "en", "en-r"), ["or"]);
  assert.deepEqual(letters("smile", "en", "en-silent-e"), ["e"]);
  assert.deepEqual(analyzeWord("покатился", "ru").spans.filter(span => span.tag === "ru-long"), [], "a long word has no single place to point at");
});

const SYLLABLES = {
  ru: {
    "послышался": "по-слы-шал-ся", "покатился": "по-ка-тил-ся", "деревню": "де-ре-вню", "большой": "боль-шой",
    "друзьями": "дру-зья-ми", "румяный": "ру-мя-ный", "подъехал": "по-дъе-хал", "съесть": "съесть", "заяц": "за-яц",
    "зайчик-побегайчик": "зай-чик- по-бе-гай-чик", "жили-были": "жи-ли- бы-ли",
  },
  kk: {
    // The six shapes of a Kazakh syllable: V, VC, CV, CVC, VCC, CVCC.
    "ата-анасы": "а-та- а-на-сы", "алтын": "ал-тын", "балалар": "ба-ла-лар", "кемпір": "кем-пір", "айтқан": "айт-қан",
    "жұртқа": "жұрт-қа", "қайтса": "қайт-са", "шартты": "шарт-ты", "әкесі": "ә-ке-сі", "кішкентай": "кіш-кен-тай",
    // у is a consonant after a vowel and a vowel after a consonant.
    "таудан": "тау-дан", "ауыл": "а-уыл", "тауып": "та-уып", "суық": "су-ық", "босатуын": "бо-са-ту-ын", "уәде": "уә-де",
    "қауіпсіз": "қа-уіп-сіз", "қоян": "қо-ян", "кейін": "ке-йін", "киімін": "ки-і-мін", "дүниеге": "дү-ни-е-ге",
  },
  en: {
    "garden": "gar-den", "little": "lit-tle", "tangled": "tan-gled", "adventure": "ad-ven-ture", "beautiful": "beau-ti-ful",
    "everyone": "ev-ery-one", "smiled": "smiled", "caves": "caves", "reading": "read-ing", "happiest": "hap-pi-est",
    "counted": "count-ed", "sentences": "sen-ten-ces", "rocket": "rock-et", "asleep": "a-sleep", "friendly": "friend-ly",
    "tomorrow": "to-mor-row", "idea": "i-de-a", "curious": "cu-ri-ous", "tortoise": "tor-toise", "three": "three",
  },
};

test("words split into syllables by the rule of their language", () => {
  for (const [language, table] of Object.entries(SYLLABLES)) {
    for (const [word, expected] of Object.entries(table)) {
      inBooks(word, language);
      assert.equal(syllables(word, language).join("-").replace(/--/g, "- "), expected, word);
    }
  }
});

test("every word of the books keeps its letters, and Russian and Kazakh syllables hold one vowel each", () => {
  // In Kazakh у is the vowel of a syllable only where no other vowel is (су, о-қу).
  const vowels = { ru: /[аеёиоуыэюя]/g, kk: /[аәеёиоөұүыіэюя]/g };
  const nuclei = (part, language) => (part.match(vowels[language]) ?? []).length || (language === "kk" && part.includes("у") ? 1 : 0);
  for (const language of ["ru", "kk", "en"]) {
    for (const word of vocabulary[language]) {
      const result = analyzeWord(word, language);
      assert.equal(result.syllables.join(""), word);
      assert.deepEqual(result.syllables, syllables(word, language));
      assert.ok(result.syllables.every(Boolean));
      for (const span of result.spans) assert.ok(span.start >= 0 && span.end <= word.length && span.start < span.end && result.tags.includes(span.tag), word);
      assert.ok(result.tags.every(tag => PATTERN_TAGS[language].includes(tag)));
      if (language === "en" || result.syllables.length < 2) continue;
      for (const part of result.syllables) assert.equal(nuclei(part, language), 1, word + ": " + part);
    }
  }
});

test("the analysed form is lower-case letters; punctuation and digits fall away", () => {
  assert.equal(phoneticForm("«Жили-были»,"), "жили-были");
  assert.equal(phoneticForm("Dragon's"), "dragons");
  assert.equal(phoneticForm("—"), "");
  assert.deepEqual(analyzeWord("", "ru"), { word: "", language: "ru", syllables: [], spans: [], tags: [] });
  assert.deepEqual(KAZAKH_HARMONY_PAIRS.map(pair => pair.join("")), ["аә", "оө", "ұү", "ыі"]);
});

test("every tag has a plain name, a one-sentence tip and fits the summary line; no long dashes", () => {
  for (const tag of Object.values(PATTERN_TAGS).flat()) {
    const copy = PATTERN_COPY[tag];
    assert.ok(copy.name && copy.inWords && copy.tip, tag);
    assert.match(copy.tip, /^[А-ЯЁ][^.!?]*\.$/u, tag + ": one sentence");
    assert.doesNotMatch(copy.name + copy.inWords + copy.tip, /[—–]/u, tag);
  }
  assert.equal(summaryLine([]), "");
  assert.equal(summaryLine(["ru-yo"]), "Чаще всего трудности в словах с буквой ё.");
  assert.equal(summaryLine(["ru-yo", "ru-j", "ru-long", "ru-rl"]),
    "Чаще всего трудности в словах с буквой ё, с буквой й и из четырёх и более слогов.");
});

// ───────────────────────── The breakdown for a reader ─────────────────────────

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 4, 12);
let nextId = 0;
const session = (language, struggledWords, daysAgo = 1, more = {}) => ({
  id: "s" + nextId++, bookId: "book-" + language, bookTitle: "", language, startedAt: NOW - daysAgo * DAY - 60000, updatedAt: NOW - daysAgo * DAY,
  currentPage: 0, currentWordIndex: 0, wordsRead: 0, durationMs: 0, wpm: 0, completed: true, struggledWords, ...more,
});
const baselines = Object.fromEntries(["ru", "kk", "en"].map(language => [language, patternBaseline(pagesOf(language), language)]));
const spread = (language, words) => hardWordsOf([session(language, words.slice(0, 6), 2), session(language, words.slice(6), 1)]);

test("hard words are collected from saved sessions with a count, a date and a language", () => {
  const words = hardWordsOf([
    session("ru", ["пребольшая", "послышался", "Послышался,", "кот", 7, ""], 3),
    session("ru", ["послышался", "заяц"], 1),
    session("kk", ["түлкі", "заяц"], 2),
    session("en", undefined, 1),
  ], { "пребольшая": 4, "нигде": 9 });
  assert.deepEqual(words.map(({ word, language, count }) => [word, language, count]), [
    ["послышался", "ru", 2], ["заяц", "ru", 1], ["заяц", "kk", 1], ["түлкі", "kk", 1], ["пребольшая", "ru", 4],
  ], "newest first; a short word, a number and a word known only to the bank are left out");
  assert.equal(words[0].lastAt, NOW - DAY, "the latest reading counts");
  assert.deepEqual(hardWordsOf([]), []);
});

test("a baseline counts each different word of four letters or more once, by length", () => {
  const baseline = patternBaseline(["Жучка и кошка. Кошка, ЖУЧКА!", "Дед тянет репку: большая-пребольшая."], "ru");
  assert.equal(baseline.words, 5, "жучка, кошка, тянет, репку, большая-пребольшая");
  assert.equal(baseline.all.tagged["ru-hissing"], 3);
  assert.deepEqual([baseline.groups["4-5"].words, baseline.groups["10+"].words], [4, 1]);
  const book = { pages: ["один", "два", "три"] };
  assert.deepEqual(pagesRead({ completed: false, currentPage: 1 }, book), ["один", "два"]);
  assert.deepEqual(pagesRead({ completed: true, currentPage: 0 }, book), book.pages);
  const read = [session("ru", [], 1, { bookId: "a", completed: false, currentPage: 0 }), session("ru", [], 200, { bookId: "b" }),
    session("kk", [], 1, { bookId: "c" }), session("ru", [], 1, { bookId: "gone" })];
  const shelf = new Map([["a", { pages: ["Жучка позвала кошку.", "Мышка пришла."] }], ["b", { pages: ["Старая книга."] }], ["c", { pages: ["Түлкі келді."] }], ["gone", null]]);
  assert.equal(readerBaseline(read, shelf, "ru", NOW).words, 3, "only the pages reached, in this language, in the window");
  assert.equal(readerBaseline(read, new Map(), "ru", NOW), null);
});

test("the chance of a count is exact", () => {
  assert.equal(chanceOfAtLeast(0, [.5, .5]), 1);
  assert.equal(chanceOfAtLeast(1, [.5, .5]), .75);
  assert.equal(chanceOfAtLeast(2, [.5, .5]), .25);
  assert.equal(chanceOfAtLeast(3, [.5, .5]), 0);
  assert.ok(Math.abs(chanceOfAtLeast(2, [.1, .2, .3]) - (.1 * .2 * .7 + .1 * .8 * .3 + .9 * .2 * .3 + .1 * .2 * .3)) < 1e-12);
});

const sound = finding => finding.text.words >= PHONETIC_EVIDENCE.minPatternWords && finding.text.lift >= PHONETIC_EVIDENCE.minLift &&
  finding.text.chance <= PHONETIC_EVIDENCE.maxChance && finding.examples.length >= 3 && finding.examples.length <= 5 &&
  finding.examples.every(example => example.phonetics.tags.includes(finding.tag));

test("no data, too little data and no books to compare with are said plainly, never filled in", () => {
  assert.equal(phoneticBreakdown([], baselines.ru, "ru", NOW).status, "empty");
  const few = phoneticBreakdown(spread("ru", ["жучка", "кошка", "мышка", "дальше", "лежать", "ладоши", "крышу"]), baselines.ru, "ru", NOW);
  assert.deepEqual([few.status, few.hardWords, few.findings.length, few.recent.length], ["collecting", 7, 0, 7]);
  const hissing = spread("ru", ["жучка", "кошка", "мышка", "дальше", "лежать", "ладоши", "крышу", "однажды", "решил", "убежал"]);
  assert.equal(phoneticBreakdown(hissing, null, "ru", NOW).status, "no-baseline");
  assert.equal(phoneticBreakdown(hissing, patternBaseline(["Жучка позвала кошку."], "ru"), "ru", NOW).status, "no-baseline");
  assert.equal(phoneticBreakdown(hissing, baselines.kk, "ru", NOW).status, "no-baseline", "a baseline of another language is none");
  assert.equal(phoneticBreakdown(hissing, baselines.ru, "kk", NOW).status, "empty", "one language at a time");
  const old = hardWordsOf([session("ru", hissing.map(entry => entry.word), PHONETIC_EVIDENCE.windowDays + 1)]);
  assert.equal(phoneticBreakdown(old, baselines.ru, "ru", NOW).status, "empty", "old stumbles no longer describe the reader");
});

test("a pattern is reported when it is clearly more frequent among the hard words than in the books", () => {
  const hissing = ["жучка", "кошка", "мышка", "дальше", "лежать", "ладоши", "крышу", "однажды", "решил", "кашу"];
  for (const word of hissing) inBooks(word, "ru");
  const words = hardWordsOf([session("ru", hissing.slice(0, 6), 2), session("ru", hissing.slice(4), 1)], { "жучка": 3 });
  const result = phoneticBreakdown(words, baselines.ru, "ru", NOW);
  assert.equal(result.status, "patterns");
  assert.equal(result.findings[0].tag, "ru-hissing");
  assert.ok(result.findings.every(sound) && result.findings.length <= 5);
  assert.deepEqual([result.findings[0].text.words, result.findings[0].text.of], [10, 10]);
  assert.deepEqual(result.findings[0].examples.map(example => example.word).slice(0, 3), ["жучка", "ладоши", "лежать"],
    "the words that were hard most often come first, then the newest");
  assert.equal(result.findings[0].acoustic, undefined, "no acoustic evidence is claimed before it exists");
  assert.ok(!result.findings.some(finding => finding.tag === "ru-rl"), "a pattern as frequent as in the books is not reported");
  assert.equal(result.recent[0].phonetics.syllables.join("-"), "ла-до-ши");

  const front = ["түлкі", "үлкен", "жүйрік", "күзеткен", "бүкіл", "жүгіреді", "түсіпті", "сүріпті", "үстелде", "дүниеге"];
  for (const word of front) inBooks(word, "kk");
  const kazakh = phoneticBreakdown(spread("kk", front), baselines.kk, "kk", NOW);
  assert.equal(kazakh.findings[0].tag, "kk-ү");
  assert.ok(kazakh.findings.every(sound));

  const silent = ["knew", "knots", "known", "knowing", "night", "light", "lights", "right", "bright", "climbed"];
  for (const word of silent) inBooks(word, "en");
  const english = phoneticBreakdown(spread("en", silent), baselines.en, "en", NOW);
  assert.equal(english.findings[0].tag, "en-silent");
  assert.ok(english.findings.every(sound));
});

test("stumbling on everything alike, or on long words only, does not invent letter patterns", () => {
  for (const language of ["ru", "kk", "en"]) {
    const everything = hardWordsOf([session(language, [...vocabulary[language]], 1)]);
    const result = phoneticBreakdown(everything, baselines[language], language, NOW);
    assert.deepEqual([result.status, result.findings], ["no-pattern", []], language);
    assert.equal(result.recent.length, PHONETIC_EVIDENCE.maxRecentWords);
  }
  const long = ["покатился", "послышался", "захотелось", "заблудилась", "ухватилась", "развалился", "собирался", "постучался", "поселиться", "перепрыгнул"];
  for (const word of long) inBooks(word, "ru");
  const result = phoneticBreakdown(spread("ru", long), baselines.ru, "ru", NOW);
  assert.deepEqual(result.findings.map(finding => finding.tag), ["ru-long"],
    "letters that are simply more likely in a longer word are compared with words of the same length");
});

test("letter scores from acoustic verification join a finding as a second source, when they exist", () => {
  const hissing = ["жучка", "кошка", "мышка", "дальше", "лежать", "ладоши", "крышу", "однажды", "решил", "кашу"];
  const words = spread("ru", hissing).map(entry => entry.word === "жучка" ? { ...entry, letterScores: [.2, 1, .4, 1, 1] }
    : entry.word === "кошка" ? { ...entry, letterScores: [1, 1, .6, 1, 1] } : entry);
  const finding = phoneticBreakdown(words, baselines.ru, "ru", NOW).findings.find(found => found.tag === "ru-hissing");
  assert.equal(finding.acoustic.letters, 3, "ж and ч of жучка, ш of кошка");
  assert.ok(Math.abs(finding.acoustic.score - .4) < 1e-9);
  assert.deepEqual(Object.keys(finding.text).sort(), ["chance", "expected", "lift", "of", "words"], "the text evidence stays as it is");
});

test("reading tips use the parent's language for every pattern and keep the original examples", () => {
  for (const ui of ["ru", "kk", "en"]) {
    const patterns = PATTERNS_BY_LANGUAGE[ui];
    const labels = PHONETIC_REPORT[ui];
    for (const tag of Object.values(PATTERN_TAGS).flat()) {
      const { name, inWords, tip } = patterns[tag];
      assert.ok(name && inWords && tip, ui + " " + tag);
      assert.match(tip, /^[^.!?]+\.$/u);
      assert.ok(summaryLine([tag], ui).includes(inWords));
      if (ui !== "ru") assert.notEqual(tip, PATTERN_COPY[tag].tip);
    }
    assert.match(patterns["kk-ң"].tip, /таң/);
    assert.match(patterns["en-silent-e"].tip, /kite/);
    assert.match(patterns["ru-yo"].tip, /мёл/);
    assert.match(labels.listen("құмырсқа"), /құмырсқа/);
    assert.ok(labels.evidence(3, 10, 2.3, false).includes(new Intl.NumberFormat(ui).format(2.3)));
    assert.notEqual(labels.evidence(3, 10, 2.3, true), labels.evidence(3, 10, 2.3, false));
  }
  assert.equal(summaryLine(["kk-ә", "en-silent-e"], "en"), "Focus practice on the letter ә and silent e at the end of a word.");
  assert.match(summaryLine(["ru-yo"], "kk"), /ё әрпі/);
});

test("parent reports, coins and settings follow the UI language even when the story is Russian", () => {
  const now = Date.now();
  const saved = session("ru", ["кувшин"], 0, {
    startedAt: now - 65000, updatedAt: now, currentPage: 1, pageCount: 7, nextWord: "смутилась",
    durationMs: 65000, wordsRead: 22, skippedWords: 1, quiz: { correct: 2, total: 3 },
    pronunciation: { matched: 2, practice: 1, unclear: 0, practiceWords: ["убежала"] },
  });
  const profile = { name: "Мирас", hardWords: { кувшин: 2 } };
  const labels = {
    ru: ["Отчёт за неделю", "7 дней", "Подробный отчёт о чтении", "2 из 3", "Страница 2 из 7", "Что такое тиыны?", "Длинные слова по слогам"],
    kk: ["Апталық есеп", "7 күн", "Оқу туралы толық есеп", "2 / 3", "7 беттің 2-беті", "Тиын қалай жиналады?", "Ұзын сөздерді буынға бөлу"],
    en: ["Weekly report", "7 days", "Detailed reading report", "2 of 3", "Page 2 of 7", "How do coins work?", "Show syllables in long words"],
  };
  for (const [language, expected] of Object.entries(labels)) {
    const html = renderToStaticMarkup(createElement(GuideSettingsContext.Provider, { value: { language } },
      createElement(WeeklyReport, { sessions: [saved], profile }),
      createElement(FamilyReadingReport, { sessions: [saved] }),
      createElement(SessionDetail, { session: { ...saved, completed: false } }),
      createElement(ReaderSettingsCard, { profileId: "test", age: 6, name: profile.name }),
      createElement(TiynExplainer)));
    for (const text of expected) assert.ok(html.includes(text), text);
    for (const word of ["кувшин", "смутилась", "убежала"]) assert.ok(html.includes(`<bdi lang="ru">${word}</bdi>`));
    assert.ok(html.includes(profile.name));
    if (language !== "ru") for (const text of labels.ru) assert.ok(!html.includes(text), text);
  }
});
