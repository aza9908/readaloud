const assert = require("node:assert/strict");
const test = require("node:test");
const { fold, stressedLetter, sameButEnding, score, summary } = require("../evaluation/roundtrip-score");
const words = require("../evaluation/ru-voice-words.json");

test("the word list: 150 Russian words, each with a decided stress", () => {
  assert.equal(words.length, 150);
  assert.equal(new Set(words.map(entry => entry.word)).size, 150);
  for (const entry of words) {
    assert.equal(fold(entry.stressed), fold(entry.word), entry.word);
    assert.ok(stressedLetter(entry.stressed) >= 0, `${entry.word} has no stress`);
  }
  for (const from of ["warm-up", "books", "shyraq"]) assert.ok(words.some(entry => entry.from === from), from);
});

test("folding drops the stress mark and ё, keeps the letters", () => {
  assert.equal(fold("Прибежа́ла,"), "прибежала");
  assert.equal(fold("Котёнок"), "котенок");
  assert.equal(stressedLetter("прибежа́ла"), 6);
  assert.equal(stressedLetter("котёнок"), 3);
  assert.equal(stressedLetter("ушёл"), 2);
});

test("an unstressed ending heard with another vowel is the same sound, not a voice error", () => {
  assert.ok(sameButEnding("родителем", "родителям", stressedLetter("роди́телем")));
  assert.ok(sameButEnding("пригрело", "пригрела", stressedLetter("пригре́ло")));
  assert.ok(!sameButEnding("прибежала", "пробежала", stressedLetter("прибежа́ла")), "a changed prefix is a mismatch");
  assert.ok(!sameButEnding("приветливо", "приветливу", stressedLetter("приве́тливо")), "у is not a reduced о");
});

// Scribe transcripts of 10 Dec 2026 (40 words, Ekaterina, Multilingual v2, slow): production stress
// marks, then every word marked with style 0. Kept as they came back.
const subset = ["прибежала", "прибежал", "приплыла", "пришла", "принесла", "приходили", "прискакала", "пригрело", "говорила",
  "говорит", "старика", "старику", "теремок", "перед", "через", "вскоре", "решил", "впереди", "крестьянкой", "царицей", "берег",
  "дерево", "жили", "кувшин", "положила", "держится", "рыбка", "были", "улыбнулся", "выглянула", "зёрнышко", "котёнок", "подсвечу",
  "родителем", "прочитанное", "получишь", "привет", "ребята", "сестрица", "приветливо"].map(word => words.find(entry => entry.word === word));
const production = "Прибежала, прибежал, приплыла, пришла, принесла. Приходили, прискакала, пригрела, говорила, говорит. Старика, старику. " +
  "Теремок, перед, через, вскоре, решил, впереди, крестьянкой, царицей. Берег, дерево, жили, кувшин, положила, держится, рыбка, были, " +
  "улыбнулся, выглянула, зернышко, котенок, под свечу. Родителям, прочитанное, получишь, привет, ребята, сестрица, приветливо";
const everyMark = production.replace("пригрела", "пригрело").replace(/приветливо$/u, "Приветливу.");

test("scoring the measured transcripts", () => {
  const prod = summary(score(subset, production));
  assert.deepEqual({ match: prod.match, ending: prod.ending, split: prod.split, mismatch: prod.mismatch, missing: prod.missing }, { match: 37, ending: 2, split: 1, mismatch: 0, missing: 0 });
  const marked = score(subset, everyMark);
  assert.deepEqual(marked.filter(row => row.verdict === "mismatch").map(row => [row.word, row.heard]), [["приветливо", "приветливу"]]);
});

test("a missing or replaced word is reported, the rest stays lined up", () => {
  const rows = score(subset.slice(0, 4), "Прибежала. Пробежал. Пришла.");
  assert.deepEqual(rows.map(row => row.verdict), ["match", "mismatch", "missing", "match"]);
});
