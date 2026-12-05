const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

// Talk turns and warm-up words in Russian came back empty from the small Zipformer; clips must
// always be decoded by GigaAM, whatever BOOKSER_RU_READING says about live reading.
test("clips are decoded by GigaAM in every language", () => {
  const source = readFileSync(path.join(__dirname, "..", "model.js"), "utf8");
  const body = source.slice(source.indexOf("async function recognize("), source.indexOf("module.exports"));
  assert.match(body, /openRecognizer\(\)/u);
  assert.doesNotMatch(body, /recognizeRussian|zipformer/u);
});

test("clip and reading transcripts leave the speech server filtered", () => {
  const source = readFileSync(path.join(__dirname, "..", "kazakhstan.js"), "utf8");
  assert.match(source, /cleanPhrase\(await transcribe\(/u);
  assert.match(source, /cleanReading\(await readAloud\(/u);
});
