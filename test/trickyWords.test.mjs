import { test } from "node:test";
import assert from "node:assert/strict";
import { syllables, pickTrickyWords, saidWord, difficulty } from "../src/lib/trickyWords.ts";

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

test("saying the word counts only when it is exactly the word", () => {
  assert.equal(saidWord("ну пребольшая", "пребольшая,"), true);
  assert.equal(saidWord("пребольша", "пребольшая"), false);
  assert.equal(saidWord("пошел", "пошёл"), true);
});
