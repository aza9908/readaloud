import { test } from "node:test";
import { readFileSync } from "node:fs";
import { practicePronunciation } from "../src/lib/practicePronunciation.ts";
import { AZHAR, kazakhTake } from "../speech/kk-practice.js";
import assert from "node:assert/strict";
import { syllables, pickTrickyWords, saidWord, hearWord, lettersForgiven, difficulty, plainWord } from "../src/lib/trickyWords.ts";

test("words split into readable syllables in Russian, Kazakh and English", () => {
  assert.deepEqual(syllables("корзинка", "ru"), ["кор", "зин", "ка"]);
  assert.deepEqual(syllables("корова", "ru"), ["ко", "ро", "ва"]);
  assert.deepEqual(syllables("пребольшая", "ru"), ["пре", "боль", "ша", "я"]);
  assert.deepEqual(syllables("майка", "ru"), ["май", "ка"]);
  assert.deepEqual(syllables("послышался", "ru"), ["по", "слы", "шал", "ся"]);
  assert.deepEqual(syllables("деревню", "ru"), ["де", "ре", "вню"]);
  assert.deepEqual(syllables("сказка", "ru"), ["ска", "зка"], "phonetic syllables for syllable-by-syllable reading");
  assert.deepEqual(syllables("бүркітші", "kk"), ["бүр", "кіт", "ші"]);
  assert.deepEqual(syllables("балапан", "kk"), ["ба", "ла", "пан"]);
  assert.deepEqual(syllables("garden", "en"), ["gar", "den"]);
  assert.deepEqual(syllables("кот", "ru"), ["кот"]);
});

test("the warm-up picks long, clustered and Kazakh-lettered words, skips short ones and names", () => {
  const pages = ["Посадил дед репку. Выросла репка большая, пребольшая.", "Позвал дед бабку. Тут пришёл Тимофей и вытянуть не может."];
  const words = pickTrickyWords(pages, "ru").map(w => w.word);
  assert.ok(words.includes("пребольшая"));
  assert.ok(!words.includes("дед") && !words.includes("репку"));
  assert.ok(!words.includes("Тимофей"), "a name mid-sentence is not practice");
  assert.ok(words.length <= 5);
  assert.equal(difficulty("кот", "ru"), 0);
  const kk = pickTrickyWords(["Ертеде бір кемпір мен шал болыпты. Олардың бүркітшісі болды."], "kk").map(w => w.word);
  assert.ok(kk.includes("бүркітшісі"));
});

test("words the child already struggled on come first and are marked", () => {
  const pages = ["Выросла репка большая, пребольшая. Внучка позвала Жучку."];
  const list = pickTrickyWords(pages, "ru", { "Внучка": 3 });
  assert.equal(list[0].word, "Внучка");
  assert.equal(list[0].practised, true);
  assert.deepEqual(pickTrickyWords(pages, "ru"), pickTrickyWords(pages, "ru"), "deterministic");
});

// What the speech server returns for a tricky word said alone, correctly, by one speaker:
// Kazakh comes back in Russian look-alike letters, Russian with one letter off now and then.
const SPOKEN_ALONE = [
  ["бүркітшісі", "буркитшиси"], ["қоңырау", "конырау"], ["әжесі", "ажеси"], ["түлкі", "тулки"],
  ["старуха", "старува"], ["пребольшая", "пребольша"], ["корзинка", "корзынка"], ["пошёл", "пошел"],
];

test("the warm-up used to refuse every one of these correctly said words (the bug the owner saw)", () => {
  // The rule before the fix: exact match of letters, with only ё folded. No Kazakh word that
  // has ә ғ қ ң ө ұ ү һ і could ever pass, and a Russian word only on a perfect transcript.
  const before = (transcript, word) => transcript.split(/\s+/).some(token => plainWord(token) === plainWord(word));
  const accepted = SPOKEN_ALONE.filter(([word, heard]) => before(heard, word));
  assert.deepEqual(accepted.map(([word]) => word), ["пошёл"], "only the ё case passed the old rule");
  for (const [word, heard] of SPOKEN_ALONE) assert.equal(hearWord(heard, word), "said", `${word} heard as ${heard}`);
});

test("a correctly said word is accepted even when the recogniser writes it a little differently", () => {
  assert.equal(hearWord("пребольшая", "пребольшая,"), "said");
  assert.equal(hearWord("ну пребольшая", "пребольшая"), "said", "the word among other heard words");
  assert.equal(hearWord("пошел", "пошёл"), "said");
  // Measured near misses of a word said alone: one letter off in a word of five letters or more.
  assert.equal(hearWord("старува", "старуха"), "said");
  assert.equal(hearWord("пребольша", "пребольшая"), "said");
  assert.equal(hearWord("корзынка", "корзинка"), "said");
  // Two letters in a long word, soft signs and doubled letters.
  assert.equal(hearWord("приболшая", "пребольшая"), "said");
  assert.equal(hearWord("длиный", "длинный"), "said");
  // The recogniser splits a long or hyphenated word.
  assert.equal(hearWord("пре большая", "пребольшая"), "said");
  assert.equal(hearWord("кое как", "кое-как"), "said");
  assert.equal(hearWord("по слышал ся", "послышался"), "said");
  assert.equal(hearWord("нупребольшая", "пребольшая"), "said", "two words run together");
  // Kazakh comes back with Russian look-alike letters, as in live reading.
  assert.equal(hearWord("буркитшиси", "бүркітшісі"), "said");
  assert.equal(hearWord("Балапандар.", "балапандар"), "said");
  assert.equal(hearWord("butterflys", "butterflies"), "said");
  assert.equal(saidWord("ну пребольшая", "пребольшая,"), true);
});

test("silence or a different word is never accepted", () => {
  for (const nothing of ["", "   ", "[unk]", "…", "- ?"]) assert.equal(hearWord(nothing, "пребольшая"), "silent");
  assert.equal(hearWord("большая", "пребольшая"), "other", "half of the word is not the word");
  assert.equal(hearWord("репка", "пребольшая"), "other");
  assert.equal(hearWord("я не знаю", "пребольшая"), "other");
  assert.equal(hearWord("машина", "корзинка"), "other");
  assert.equal(hearWord("картинка", "корзинка"), "other", "two letters differ in a word of eight");
  assert.equal(hearWord("ложка", "кошка"), "other", "the first letter is never forgiven");
  assert.equal(hearWord("дом", "кот"), "other");
  assert.equal(hearWord("код", "кот"), "other", "short words must be exact");
  assert.equal(hearWord("балалар", "балапандар"), "other");
  assert.equal(hearWord("garden", "butterflies"), "other");
  assert.equal(saidWord("", "пошёл"), false);
  assert.equal(saidWord("большая", "пребольшая"), false);
});

test("how many letters are forgiven grows with the length of the word", () => {
  assert.deepEqual([3, 4, 5, 8, 9, 14].map(lettersForgiven), [0, 0, 1, 1, 2, 2]);
});

test("every default Kazakh warm-up uses a single recording for all three buttons", () => {
  const books = JSON.parse(readFileSync(new URL("../seed/books.full.json", import.meta.url), "utf8"));
  const titles = books.filter(book => book.language === "kk");
  assert.ok(titles.length > 0);
  for (const book of titles) {
    const cards = pickTrickyWords(book.pages, "kk", {}, 8).slice(0, 3);
    assert.equal(cards.length, 3, book.title);
    for (const { word } of cards) {
      const { spoken, voiceSyllables } = practicePronunciation(word, "kk");
      const take = kazakhTake(AZHAR, spoken);
      assert.ok(take, book.title + " / " + spoken);
      assert.equal(kazakhTake(AZHAR, voiceSyllables.join("·"), true), take, word);
      assert.equal(take.segments.length, voiceSyllables.length, word);
    }
  }
});

test("all recorded Kazakh words match the actual card spelling, hyphens and syllable plan", () => {
  const timings = JSON.parse(readFileSync(new URL("../server/deploy/kk-practice/timings.json", import.meta.url), "utf8"));
  for (const [split, ends] of Object.entries(timings)) {
    const word = split.replaceAll("·", "");
    const card = practicePronunciation(word, "kk");
    assert.equal(card.voiceSyllables.join("·"), split);
    const take = kazakhTake(AZHAR, word.toUpperCase());
    assert.ok(take.audio.length > 1500 && take.audio.subarray(0, 3).toString() === "ID3", word);
    assert.deepEqual(take.segments.map(s => Math.round(1000 * s.end)), ends);
    assert.ok(take.segments.every(s => s.end - s.start > .055), word);
  }
  assert.equal(kazakhTake(AZHAR, "пі·сір·іпті", true), undefined);
  assert.equal(kazakhTake(AZHAR, "Әжем бауырсақ пісіріпті."), undefined);
  assert.equal(kazakhTake("other-voice", "пісіріпті"), undefined);
});
