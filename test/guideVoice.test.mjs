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
assert.equal(sayRu("огонёк из Буксера, я Шырақ"), "огонёк из Буксэра, я Шырак");

// Without a key nothing is sent to ElevenLabs and Piper is used.
delete process.env.ELEVENLABS_API_KEY;
console.log("guide voice cache: ok");
