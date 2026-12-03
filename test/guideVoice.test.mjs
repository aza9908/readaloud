import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { speakable, voiceStyle } = require("../speech/guide-voice.js");

assert.equal(speakable("ru", "Привет,  я Шырақ!"), "Привет, я Шырак!");
assert.equal(speakable("ru", "ӘЖЕ мен ата"), "АЖЕ мен ата");
assert.equal(speakable("kk", "Сәлем, мен Шырақпын"), "Сәлем, мен Шырақпын");
assert.equal(voiceStyle("ru", false).pitch, 1, "the male Russian voice keeps its natural pitch");
assert.equal(voiceStyle("kk", false).pitch, 1, "the male Kazakh voice keeps its natural pitch");
console.log("guide voice: ok");
