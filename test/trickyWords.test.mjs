import { test } from "node:test";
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
