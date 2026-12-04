const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { HotwordSpeller, expectedWords } = require("../hotwords");
const { createSpeechServer } = require("../kazakhstan");

const START = "▁";
const vocabulary = ["<blk>", `${START}ко`, "т", `${START}кот`, "ш", "ка", `${START}кош`, "к", "а", "о", `${START}к`, `${START}`, "е", "ж", "л", "и", "ы"];

test("spells a word from the pieces of tokens.txt, shortest spellings first, with the bonus shared by the pieces", () => {
  const speller = new HotwordSpeller(vocabulary);
  assert.deepEqual(speller.segmentations("кот")[0], [`${START}кот`]);
  assert.deepEqual(speller.segmentations("кот")[1], [`${START}ко`, "т"]);
  const phrases = speller.phrases(["кот", "кошка"], 3).split("/");
  assert.equal(phrases[0], `${START}кот :3.000`);
  assert.equal(phrases[1], `${START}ко т :1.500`);
  // Every spelling starts with the word-start piece, so sherpa-onnx takes it as pre-tokenised.
  for (const phrase of phrases) assert.ok(phrase.startsWith(START), phrase);
  assert.ok(phrases.includes(`${START}кош ка :1.500`));
  // A word with a letter the vocabulary lacks has no spelling and is left out, not sent broken.
  assert.equal(speller.phrases(["дом"], 3), "");
  assert.equal(speller.segmentations("кот").length <= 6, true);
});

test("expectedWords keeps up to twelve plain lowercase words and drops everything else", () => {
  assert.deepEqual(expectedWords(["Кот,", "пошёл", "", 7, "кот", "x".repeat(40), "the-cat"]), ["кот", "пошел", "thecat"]);
  assert.deepEqual(expectedWords("кот"), []);
  assert.deepEqual(expectedWords(undefined), []);
  assert.equal(expectedWords(Array.from({ length: 30 }, (_, i) => "w" + i)).length, 12);
});

test("the reading endpoint passes the expected words to the decoder and works without them", async () => {
  const calls = [];
  const server = createSpeechServer({
    verifyToken: async () => "family-1",
    usageFile: path.join(mkdtempSync(path.join(tmpdir(), "bookser-speech-")), "usage.db"),
    readAloud: async (samples, language, expect) => { calls.push({ language, expect, samples: samples.length }); return { text: "кот", tokens: ["кот"], timestamps: [0.1] }; },
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const pcm = Buffer.alloc(16000 * 2);
  for (let i = 0; i < 16000; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), i * 2);
  const post = body => fetch(`http://127.0.0.1:${port}/api/speech/reading`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer token" }, body: JSON.stringify(body),
  });
  const session = "ab".repeat(12);
  const first = await post({ language: "ru", session, prevLength: 0, keep: 0, pcm: pcm.toString("base64"), expect: ["Кот", "сидел", 5] });
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { text: "кот", tokens: ["кот"], timestamps: [0.1] });
  assert.deepEqual(calls[0].expect, ["кот", "сидел"]);
  const second = await post({ language: "ru", session, prevLength: 16000, keep: 16000, pcm: "" });
  assert.equal(second.status, 200);
  assert.deepEqual(calls[1].expect, []);
  server.close();
});
