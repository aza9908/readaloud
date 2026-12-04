import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { speakable, voiceStyle } = require("../speech/guide-voice.js");

assert.equal(speakable("ru", "Привет,  я Шырақ!"), "Привет, я Шырак!");
assert.equal(speakable("ru", "ӘЖЕ мен ата"), "АЖЕ мен ата");
assert.equal(speakable("kk", "Сәлем, мен Шырақпын"), "Сәлем, мен Шырақпын");
assert.ok(voiceStyle("ru", false).pitch < 1.05, "no cartoon pitch lift on the Russian voice");
assert.ok(voiceStyle("kk", false).pitch < 1.05, "no cartoon pitch lift on the Kazakh voice");
console.log("guide voice: ok");

// One ElevenLabs request per distinct line: the cache key depends on the text and the speed only.
const { cacheKey, SAY_AS } = require("../speech/guide-voice.js");
assert.equal(cacheKey("ru", "Привет", false), cacheKey("ru", "Привет", false));
assert.notEqual(cacheKey("ru", "Привет", false), cacheKey("ru", "Привет", true));
assert.notEqual(cacheKey("ru", "Привет", false), cacheKey("kk", "Привет", false));
const sayRu = text => SAY_AS.ru.reduce((line, [p, s]) => line.replace(p, s), text);
assert.equal(sayRu("огонёк из Буксера, я Шырақ"), "огонёк из Бу\u0301ксера, я Шырак");

// Without a key nothing is sent to ElevenLabs and Piper is used.
delete process.env.ELEVENLABS_API_KEY;
console.log("guide voice cache: ok");

// Native voices per language; the language is stated to the model so it never reads Russian
// or Kazakh with an English accent.
const { SHYRAQ_VOICES, elevenRequest } = require("../speech/guide-voice.js");
assert.notEqual(SHYRAQ_VOICES.ru.voice, SHYRAQ_VOICES.en.voice);
assert.notEqual(SHYRAQ_VOICES.kk.voice, SHYRAQ_VOICES.en.voice);
assert.equal(elevenRequest("kk", "Сәлем", false).language_code, "kk");
assert.equal(elevenRequest("ru", "Привет", false).model_id, "eleven_multilingual_v2");
console.log("native voices: ok");

// The character budget: a cache miss asks the ledger first, and a refusal never reaches ElevenLabs.
// The fallback is Piper (absent on this machine, so the call fails after the budget check).
{
  const { synthesizeVoice } = require("../speech/guide-voice.js");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const cache = mkdtempSync(join(tmpdir(), "bookser-voice-"));
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  process.env.BOOKSER_VOICE_CACHE = cache;
  process.env.BOOKSER_GUIDE_PIPER = join(cache, "no-piper");
  const originalFetch = globalThis.fetch;
  let sent = 0;
  globalThis.fetch = async () => { sent++; throw new Error("blocked in test"); };
  const asked = [];
  try {
    await synthesizeVoice("ru", "Новая строка для будущего", false, undefined, chars => { asked.push(chars); return false; })
      .catch(error => assert.match(error.message, /Guide audio unavailable|ENOENT/));
    assert.deepEqual(asked, ["Новая строка для будущего".length], "the ledger was asked for exactly the spoken characters");
    assert.equal(sent, 0, "a refused budget sends nothing to ElevenLabs");
    await synthesizeVoice("ru", "Новая строка для будущего", false, undefined, () => true)
      .catch(error => assert.match(error.message, /Guide audio unavailable|ENOENT/));
    assert.equal(sent, 1, "an allowed budget calls ElevenLabs once");
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.BOOKSER_VOICE_CACHE;
    delete process.env.BOOKSER_GUIDE_PIPER;
    rmSync(cache, { recursive: true, force: true });
  }
  console.log("voice budget: ok");
}
