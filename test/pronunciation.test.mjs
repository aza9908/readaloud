import { readFileSync } from "node:fs";
import { practiceGroups, practicePronunciation, tappedPronunciation } from "../src/lib/practicePronunciation.ts";
import { bookStressFor } from "../src/lib/glossary.ts";
import { bookStressTable } from "../src/lib/narrationStress.ts";
import { scienceShelf } from "../src/lib/scienceShelf.ts";
import { planNames, storyPlans, tellPlan } from "../src/lib/storyGen.ts";
import { pickTrickyWords } from "../src/lib/trickyWords.ts";
import { practicePool, practiceWord } from "../src/lib/wordPractice.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACUTE, spokenWord, stressOf, syllablePlan, teachingSyllables } from "../src/lib/pronunciation.ts";

test("teaching syllables: one vowel each, й ь ъ stay with the syllable before, hyphens split", () => {
  assert.deepEqual(teachingSyllables("корзинка", "ru"), ["кор", "зин", "ка"]);
  assert.deepEqual(teachingSyllables("Внучка", "ru"), ["Вну", "чка"]);
  assert.deepEqual(teachingSyllables("большая", "ru"), ["боль", "ша", "я"]);
  assert.deepEqual(teachingSyllables("майка", "ru"), ["май", "ка"]);
  assert.deepEqual(teachingSyllables("подъезд", "ru"), ["по", "дъезд"], "ъ stays with the letter before it");
  assert.deepEqual(teachingSyllables("жили-были", "ru"), ["жи", "ли", "бы", "ли"]);
  assert.deepEqual(teachingSyllables("«Репка»,", "ru"), ["Ре", "пка"], "punctuation dropped, open syllables");
  assert.deepEqual(teachingSyllables("бүркітші", "kk"), ["бүр", "кіт", "ші"]);
  assert.deepEqual(teachingSyllables("Балапан", "kk"), ["Ба", "ла", "пан"], "the capital letter is kept");
  assert.deepEqual(teachingSyllables("оқу", "kk"), ["о", "қу"]);
  assert.deepEqual(teachingSyllables("garden", "en"), ["gar", "den"]);
  for (const [word, language] of [["пребольшая", "ru"], ["бүркітшісі", "kk"], ["Тимофей", "ru"]]) {
    assert.equal(teachingSyllables(word, language).join(""), word, "syllables join back into " + word);
  }
});

test("Russian stress: ё, then the dictionary, then safe suffix rules, otherwise unknown", () => {
  assert.deepEqual(stressOf("клёна", "ru"), { letters: [2], source: "yo" });
  assert.deepEqual(stressOf("корзинка", "ru"), { letters: [4], source: "dictionary" });
  assert.deepEqual(stressOf("Пребольшая", "ru"), { letters: [8], source: "dictionary" }, "case does not matter");
  assert.deepEqual(stressOf("жили-были", "ru"), { letters: [1, 6], source: "dictionary" });
  assert.deepEqual(stressOf("внимание", "ru"), { letters: [4], source: "rule" });
  assert.deepEqual(stressOf("учитель", "ru"), { letters: [2], source: "rule" });
  assert.deepEqual(stressOf("мальчик", "ru"), { letters: [1], source: "rule" });
  assert.deepEqual(stressOf("медвежонок", "ru"), { letters: [6], source: "rule" });
  assert.deepEqual(stressOf("кот", "ru"), { letters: [1], source: "single" });
  assert.deepEqual(stressOf("двигатель", "ru").letters, [], "a known exception to a rule stays unknown");
  assert.deepEqual(stressOf("вдохновлялась", "ru").letters, [], "no guess when nothing is sure");
});

test("Kazakh stress falls on the last syllable; English is left to the voice", () => {
  assert.deepEqual(stressOf("балапан", "kk").letters, [5]);
  assert.deepEqual(stressOf("бүркітші", "kk").letters, [7]);
  assert.deepEqual(stressOf("оқу", "kk").letters, [2], "у after a consonant is the vowel");
  assert.deepEqual(stressOf("тау", "kk").letters, [1], "у after a vowel is not");
  assert.deepEqual(stressOf("garden", "en").letters, []);
});

test("the voice gets an acute after the Russian stressed vowel, nothing for one syllable, ё or other languages", () => {
  assert.equal(spokenWord("корзинка", "ru"), "корзи" + ACUTE + "нка");
  assert.equal(spokenWord("Жили-были", "ru"), "Жи" + ACUTE + "ли-бы" + ACUTE + "ли");
  assert.equal(spokenWord("пошёл", "ru"), "пошёл");
  assert.equal(spokenWord("кот", "ru"), "кот");
  assert.equal(spokenWord("вдохновлялась", "ru"), "вдохновлялась");
  assert.equal(spokenWord("балапан", "kk"), "балапан");
});

test("the syllable plan marks the stressed syllable and carries its acute", () => {
  assert.deepEqual(syllablePlan("корзинка", "ru"), [
    { text: "кор", stressed: false, spoken: "кор" },
    { text: "зин", stressed: true, spoken: "зи" + ACUTE + "н" },
    { text: "ка", stressed: false, spoken: "ка" },
  ]);
  assert.deepEqual(syllablePlan("балапан", "kk").map(part => part.stressed), [false, false, true]);
  assert.deepEqual(syllablePlan("жили-были", "ru").map(part => part.stressed), [true, false, true, false]);
  assert.deepEqual(syllablePlan("кот", "ru"), [{ text: "кот", stressed: false, spoken: "кот" }]);
});

test("every starter word of the word game has a known stress: Russian from the dictionary, Kazakh by rule or loanword entry", async () => {
  const { STARTER_WORDS } = await import("../src/lib/wordPractice.ts");
  for (const word of STARTER_WORDS.ru) {
    const stress = stressOf(word, "ru");
    assert.equal(stress.source, "dictionary", word + " needs an explicit entry");
    assert.equal(stress.letters.length, 1, word);
    const plan = syllablePlan(word, "ru");
    assert.equal(plan.filter(part => part.stressed).length, 1, word + ": exactly one stressed syllable");
    assert.ok(practiceWord(word, "ru").spoken.includes(ACUTE) || word.includes("ё"), word + " reaches the voice with its stress");
  }
  // The stressed syllable where a Russian speaker puts it.
  const expected = { "машина": 1, "яблоко": 0, "бабочка": 0, "радуга": 0, "карандаш": 2, "качели": 1, "снеговик": 2, "солнышко": 0,
    "черепаха": 2, "кузнечик": 1, "мячик": 0, "пирожок": 2, "барабан": 2, "самолёт": 2, "котёнок": 1, "ёлочка": 0, "тарелка": 1 };
  for (const [word, index] of Object.entries(expected)) {
    assert.equal(syllablePlan(word, "ru").findIndex(part => part.stressed), index, word);
  }
  for (const word of STARTER_WORDS.kk) {
    const stress = stressOf(word, "kk");
    assert.equal(stress.letters.length, 1, word);
    const plan = syllablePlan(word, "kk");
    // A one-syllable word (бұлт) has its stress but nothing to mark on the card.
    assert.equal(plan.filter(part => part.stressed).length, plan.length > 1 ? 1 : 0, word);
  }
  // Native Kazakh words: the last syllable; loanwords keep their own stress.
  assert.equal(syllablePlan("велосипед", "kk").findIndex(part => part.stressed), 3);
  assert.deepEqual(stressOf("машина", "kk"), { letters: [3], source: "dictionary" });
  assert.equal(syllablePlan("автобус", "kk").findIndex(part => part.stressed), 1);
  assert.equal(syllablePlan("домбыра", "kk").findIndex(part => part.stressed), 2);
  assert.equal(spokenWord("машина", "kk"), "машина", "Kazakh is sent as written: the native voice places the stress");
});

test("the word, coloured vowel, syllables and Shyraq's word game follow the book", () => {
  for (const [word, expected] of [
    ["Обрадовался", "Обра́довался"], ["взъерошенный", "взъеро́шенный"], ["прибежала", "прибежа́ла"],
    ["Теремок", "Теремо́к"], ["плавание", "пла́вание"], ["Корабельщики", "Корабе́льщики"],
    ["лисичка-сестричка", "лиси́чка-сестри́чка"],
    ["Тесная‑претесная", "Те́сная-прете́сная"], ["какого-нибудь", "како́го-нибудь"],
    ["Жили-были", "Жи́ли-бы́ли"], ["котёнок", "котёнок"], ["волк", "волк"],
    ["замок", "замок"], ["мама-то", "ма́ма-то"],
  ]) {
    const result = practicePronunciation(word, "ru");
    assert.equal(result.spoken, expected, word);
    assert.equal(tappedPronunciation(word, "ru"), expected);
    assert.equal(result.voiceSyllables.join(""), expected.toLowerCase());
  }
  for (const spelling of ["до́ма", "дома́"]) {
    const book = bookStressTable({ дома: spelling });
    const p = practicePronunciation("дома", "ru", book);
    assert.deepEqual(p.stress.letters, [spelling.indexOf(ACUTE) - 1]);
    assert.equal(p.spoken, spelling);
    assert.equal(p.voiceSyllables.join(""), spelling);
    const [talk] = practicePool("ru", ["дома"], 0, 1, book);
    assert.equal(talk.spoken, spelling);
    assert.deepEqual(talk.voiceSyllables, p.voiceSyllables);
  }
  assert.deepEqual(practicePronunciation("па".repeat(14), "ru").voiceSyllables, [], "fall back to a whole word");
  for (const [word, lang] of [["балалар", "kk"], ["apple", "en"]]) {
    const p = practicePronunciation(word, lang, bookStressTable({ дома: "дома́" }));
    assert.equal(p.spoken, word);
    assert.deepEqual(p.plan, syllablePlan(word, lang));
  }
});

// Science books and offline story templates live outside the seed library.
// A different protagonist may change the top eight words on a short page.
function warmupBooks(language) {
  const library = JSON.parse(readFileSync(new URL("../seed/books.full.json", import.meta.url), "utf8"));
  const generated = storyPlans.flatMap(plan => planNames(plan, language).map(name => {
    const [title, ...pages] = tellPlan(plan, language, name);
    return { id: plan.id, language, title, pages, origin: "generated", isCustom: true };
  }));
  return [...library, ...scienceShelf, ...generated].filter(book => book.language === language);
}

test("Russian story homographs keep their contextual stress in both audio modes", () => {
  const sugar = bookStressTable(bookStressFor({ origin: "generated", language: "ru", title: "Пустая сахарница" }));
  for (const [word, spoken] of [["просыпалось", "просы́палось"], ["пересыпала", "пересы́пала"]]) {
    assert.equal(tappedPronunciation(word, "ru", sugar), spoken);
    assert.equal(practicePronunciation(word, "ru", sugar).voiceSyllables.join(""), spoken);
  }
  assert.equal(bookStressFor({ id: "custom", language: "ru", title: "Пустая сахарница", isCustom: true }), undefined);
});

test("every Russian book's warm-up and expanded practice list use consistent stress and valid audio parts", () => {
  const russian = warmupBooks("ru");
  assert.ok(russian.length >= 24);
  for (const book of russian) {
    const id = book.collection === "library" ? "bookser-library-" + book.id : book.id;
    const overrides = bookStressTable(bookStressFor({ ...book, id }));
    if (book.origin !== "generated") assert.deepEqual(overrides, bookStressTable(book.stress), book.title);
    const words = pickTrickyWords(book.pages, "ru", {}, 8);
    assert.ok(words.length >= 3, book.title);
    for (const { word } of words) {
      const label = book.title + " / " + word;
      const { spoken, plan, stress, voiceSyllables } = practicePronunciation(word, "ru", overrides);
      const voicedWord = word === "развернутой" ? "развёрнутой" : word;
      assert.equal(spoken.replaceAll(ACUTE, ""), voicedWord, label);
      assert.equal(spoken, tappedPronunciation(word, "ru", overrides), label);
      assert.equal(voiceSyllables.join(""), spoken.toLowerCase(), label);
      assert.ok(voiceSyllables.length <= 12 && voiceSyllables.every(part => /^[\p{L}\p{M}'’-]{1,16}$/u.test(part)), label);
      assert.equal(plan.filter(part => part.stressed).length, stress.letters.length, label);
      assert.equal(plan.map(part => part.text).join(""), voicedWord.replaceAll("-", ""), label);
      for (const part of spoken.toLowerCase().split("-")) {
        const multi = (part.match(/[аеёиоуыэюя]/gu) ?? []).length > 1;
        const count = (part.match(/[ё́]/gu) ?? []).length;
        assert.ok(count <= 1, label);
        if (multi && part !== "нибудь") assert.equal(count, 1, label);
        assert.doesNotMatch(part, /(^|[^аеёиоуыэюя])́|ё́/u, label);
      }
    }
  }
});

test("Kazakh book taps, cards and syllables share the native spelling and reviewed verb stress", async () => {
  const { default: { elevenRequest } } = await import("../speech/guide-voice.js");
  const books = warmupBooks("kk");
  assert.ok(books.length >= 24);
  const checked = new Set();
  for (const book of books) {
    for (const token of book.pages.join(" ").split(/\s+/u)) {
      const word = token.replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
      if (!word || checked.has(word)) continue;
      checked.add(word);
      const label = book.title + " / " + word;
      const { spoken, voiceSyllables, plan } = practicePronunciation(word, "kk");
      assert.equal(spoken, tappedPronunciation(word, "kk"), label);
      assert.equal(voiceSyllables.join(""), spoken.toLowerCase(), label);
      assert.ok(voiceSyllables.length <= 12 && voiceSyllables.every(part => /^[\p{L}\p{M}'’-]{1,16}$/u.test(part)), label);
      assert.equal(plan.map(part => part.text).join(""), spoken.replaceAll("-", ""), label);
      const body = elevenRequest("kk", spoken, true);
      assert.equal(body.language_code, "kk", label);
      assert.equal(body.text.replace(ACUTE, ""), spoken + ".", label);
      if (/ң/iu.test(word)) {
        assert.deepEqual(elevenRequest("kk", spoken, false), body, label);
        assert.equal(elevenRequest("kk", voiceSyllables.join(""), true).text, body.text.toLowerCase(), label);
      }
      if (body.text.includes(ACUTE)) {
        const index = body.text.indexOf(ACUTE) - 1;
        assert.deepEqual(stressOf(word, "kk").letters, [index], label);
        let start = 0;
        for (const part of plan) {
          assert.equal(!!part.stressed, index >= start && index < start + part.text.length, label);
          start += part.text.length;
        }
      }
    }
  }
  assert.equal(tappedPronunciation("ата‑анасы", "kk"), "ата-анасы");
  assert.deepEqual(practicePronunciation("ата‑анасы", "kk").voiceSyllables, ["а", "та-", "а", "на", "сы"]);
  assert.ok(checked.has("жібереді"));
  const [verb] = practicePool("kk", ["Жібереді"], 0, 1);
  assert.deepEqual(verb.voiceSyllables, ["жі", "бе", "ре", "ді"]);
  assert.equal(verb.stressed, 2);
  assert.deepEqual(stressOf("жіберді", "kk").letters, [6], "the past tense keeps its final stress");
  assert.deepEqual(stressOf("айды", "kk").letters, [3], "the accusative keeps its final stress");
  assert.deepEqual(stressOf("Жарайсың", "kk").letters, [3]);
  assert.deepEqual(stressOf("білесіңдер", "kk").letters, [3]);
  assert.deepEqual(stressOf("даусың", "kk").letters, [4], "a possessive noun keeps its final stress");
});

test("Kazakh personal endings and exceptions use the same vowel on the card and in speech", async () => {
  const { default: voice } = await import("../speech/guide-voice.js");
  for (const annotated of ["біле́мін", "бауырса́қпын", "бара́мыз", "е́шкімге", "бә́ріне", "ә́рқайсысына", "қарға́дай", "авто́бус"]) {
    const text = annotated.replace(ACUTE, "");
    const { spoken, voiceSyllables, stress } = practicePronunciation(text, "kk");
    assert.deepEqual(stress.letters, [annotated.indexOf(ACUTE) - 1]);
    for (const slow of [true, false]) {
      assert.equal(voice.elevenRequest("kk", spoken, slow).text, annotated + ".");
      assert.equal(voice.elevenRequest("kk", voiceSyllables.join(""), slow).text, annotated + ".");
    }
  }
  for (const text of ["қымыз", "қолғабын", "сәбіз", "жұмысың"]) {
    assert.equal(voice.elevenRequest("kk", text, true).text, text + ".");
  }
});

test("the warm-up keeps the two halves of a compound together and sends the matching syllables", () => {
  for (const [word, printed, spoken] of [
    ["Медведь", "Мед-ведь", "мед·ве́дь"],
    ["медведю", "мед-ве-дю", "мед·ве́·дю"],
    ["лисичка-сестричка", "ли-сич-ка - сес-трич-ка", "ли·си́ч·ка-·сес·три́ч·ка"],
    ["Тесная‑претесная", "Тес-на-я - пре-тес-на-я", "те́с·на·я-·пре·те́с·на·я"],
    ["Жили‐были", "Жи-ли - бы-ли", "жи́·ли-·бы́·ли"],
  ]) {
    const { plan, stress, voiceSyllables } = practicePronunciation(word, "ru");
    const groups = practiceGroups(word, plan);
    assert.equal(groups.map(g => g.text + g.hyphen).join(""), word);
    assert.equal(groups.map(g => g.tiles.map(t => t.text).join("-")).join(" - "), printed);
    assert.equal(voiceSyllables.join("·"), spoken);
    assert.equal(groups.flatMap(g => g.tiles).filter(t => t.stressed).length, stress.letters.length);
    assert.equal(practiceWord(word, "ru").syllableText, spoken.replaceAll("-·", " - ").replaceAll("·", "-"));
  }
});
