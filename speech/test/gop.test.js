const test = require("node:test");
const assert = require("node:assert/strict");
const { competitors, forwardScore, decide, gopSetting, acceptSetting } = require("../gop");

// A toy CTC: vocabulary [blank, к, о, т, и, а], frames that clearly spell what was said.
const V = ["_", "к", "о", "т", "и", "а"];
function frames(spoken, pad = 2) {
  const seq = [...Array(pad).fill("_"), ...[...spoken].flatMap(letter => [letter, letter, "_"]), ...Array(pad).fill("_")];
  const data = new Float32Array(seq.length * V.length);
  seq.forEach((symbol, t) => V.forEach((v, k) => { data[t * V.length + k] = Math.log(v === symbol ? 0.9 : 0.1 / (V.length - 1)); }));
  return { data, frames: seq.length };
}
const ids = word => [...word].map(letter => V.indexOf(letter));
const score = (audio, word) => forwardScore(audio.data, audio.frames, V.length, 0, ids(word));

test("the page word fits its own audio better than a misreading, and the misreading wins on its own audio", () => {
  const said = frames("кот");
  assert.ok(score(said, "кот") > score(said, "кит") + 3);
  const wrong = frames("кит");
  assert.ok(score(wrong, "кит") > score(wrong, "кот") + 3);
  assert.equal(decide(score(wrong, "кот"), [{ word: "кит", score: score(wrong, "кит") }], 1).refuse, true);
  assert.equal(decide(score(said, "кот"), [{ word: "кит", score: score(said, "кит") }], 1).refuse, false);
});

test("a word with a letter dropped inside is told apart from the whole word", () => {
  const said = frames("кота");
  assert.ok(score(frames("кот"), "кот") > score(frames("кот"), "кт") + 2);
});

test("rivals: one letter changed, dropped or added, never the end of the word itself", () => {
  const rivals = competitors("кот", "ru");
  for (const rival of ["кит", "гот", "коат"]) assert.ok(rivals.includes(rival), rival);
  assert.ok(competitors("сказка", "ru").includes("саза") === false && competitors("сказка", "ru").includes("сказа"));
  assert.ok(!competitors("мен", "kk").includes("мн") && !competitors("occurred", "en").includes("occured"));
  for (const rival of ["от", "ко", "кота", "скот", "кот", "код"]) assert.ok(!rivals.includes(rival), rival);
  const kazakh = competitors("қол", "kk");
  assert.ok(kazakh.includes("қөл") && kazakh.includes("кол"));
});

test("the switch is off by default and takes one margin or one per language", () => {
  assert.equal(acceptSetting(""), undefined);
  assert.deepEqual(acceptSetting("ru=3,kk=3,en=3"), { margins: { ru: 3, kk: 3, en: 3 } });
  assert.equal(gopSetting(""), undefined);
  assert.equal(gopSetting("off"), undefined);
  assert.deepEqual(gopSetting("1.5"), { margins: { ru: 1.5, kk: 1.5, en: 1.5 }, confidence: 1 });
  assert.deepEqual(gopSetting("kk=1;ru=2", "0.9"), { margins: { kk: 1, ru: 2 }, confidence: 0.9 });
});
