import { test } from "node:test";
import assert from "node:assert/strict";
import { expectedContext, expectedWords } from "../src/lib/expectedWords.ts";
import { ReadingAudio } from "../src/lib/readingAudio.ts";

const RATE = 16000;

test("the request names the cursor word's place among the expected words", () => {
  // From the word before the cursor: the cursor word is second.
  assert.deepEqual(expectedContext(["Серому", "волку,", "сказала"], 1), { expect: ["серому", "волку", "сказала"], at: 1 });
  // At the start of a page there is no word before the cursor.
  assert.deepEqual(expectedContext(["Жили-были", "дед"], 0), { expect: ["жили", "были", "дед"], at: 0 });
  assert.deepEqual(expectedContext(["the", "dog's", "bone"], 1, "en"), { expect: ["the", "dog's", "bone"], at: 1 });
  // A repeated word is sent once; the index points at it.
  assert.deepEqual(expectedContext(["ну", "ну", "погоди"], 1), { expect: ["ну", "погоди"], at: 0 });
  // Punctuation only, or no cursor word: no index (the server then gives no second opinion).
  assert.equal(expectedContext(["—", "кот"], 0).at, -1);
  assert.equal(expectedContext(["кот"], -1).at, -1);
  assert.deepEqual(expectedContext(["кот"], 0).expect, expectedWords(["кот"]));
});

/** A voice-like tone for `seconds`, then silence for `pause` seconds. */
function word(seconds, pause) {
  const samples = new Float32Array(Math.round((seconds + pause) * RATE));
  for (let i = 0; i < seconds * RATE; i++) samples[i] = 0.2 * Math.sin(2 * Math.PI * 200 * i / RATE);
  return samples;
}

function firstSnapshot(audio, samples) {
  for (let at = 0; at < samples.length; at += 1024) {
    audio.push(samples.subarray(at, at + 1024));
    const snapshot = audio.snapshot();
    if (snapshot) return snapshot;
  }
  return undefined;
}

test("a window says how much context it already starts with", () => {
  const audio = new ReadingAudio(RATE);
  audio.push(new Float32Array(RATE));
  // A word read alone: the window starts with the word itself.
  const alone = firstSnapshot(audio, word(0.7, 0));
  assert.ok(alone);
  assert.equal(alone.lead, 0);
  // Finish it with a pause, then the next word soon after: the previous word is prepended.
  audio.accept(alone, { text: "", tokens: [], timestamps: [] }, 0.1, () => false);
  audio.push(new Float32Array(Math.round(1.2 * RATE)));
  for (let snapshot = audio.snapshot(); snapshot; snapshot = audio.snapshot()) audio.accept(snapshot, { text: "", tokens: [], timestamps: [] }, 0.1, () => true);
  const next = firstSnapshot(audio, word(0.7, 0));
  assert.ok(next);
  assert.ok(next.lead > 0.5 && next.lead < 1.2, String(next.lead));
});
