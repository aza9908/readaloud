// Live reading on the speech server: looks at the phrase overlap (the next leaves while the last is
// decoded), and their answers must still move the cursor in order and from the right audio.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ReadingAudio } from "../src/lib/readingAudio.ts";

const RATE = 16000;
const tuning = { ...ReadingAudio.tuning };
afterEach(() => Object.assign(ReadingAudio.tuning, tuning));

/** Voice-like tone (or silence) in 20 ms blocks, as the microphone delivers it. */
function feed(audio, seconds, loud = true) {
  for (let t = 0; t < Math.round(seconds / 0.02); t++) {
    const block = new Float32Array(RATE * 0.02);
    if (loud) for (let i = 0; i < block.length; i++) block[i] = 0.2 * Math.sin(2 * Math.PI * 180 * i / RATE);
    audio.push(block);
  }
}
/** Feeds speech until a look is due, returns it and how long that took. */
function nextLook(audio, limit = 3) {
  for (let t = 0; t < limit; t += 0.02) {
    const look = audio.snapshot();
    if (look) return { look, waited: t };
    feed(audio, 0.02);
  }
  return {};
}
/** A decoder answer: `words` at the given times (seconds from the window start). */
const answer = (...words) => ({
  text: words.map(([word]) => word).join(" "),
  tokens: words.flatMap(([word], i) => i ? [" ", word] : [word]),
  timestamps: words.flatMap(([, at], i) => i ? [at, at] : [at]),
});

test("the next look leaves while the last one is being decoded, one probe gap later", () => {
  Object.assign(ReadingAudio.tuning, { parallel: 2, minProbe: 0.2, paceShare: 0.3, fastPaceBelow: 10 });
  const audio = new ReadingAudio(RATE);
  const first = nextLook(audio).look;
  assert.ok(first && !first.final);
  assert.equal(audio.snapshot(), undefined, "not again at once");
  const { look: second, waited } = nextLook(audio);
  assert.ok(second, "a second look before the first is answered");
  assert.ok(waited >= 0.19 && waited <= 0.3, `probe gap ${waited}`);
  assert.ok(second.end > first.end);
});

test("an answer older than one already used is dropped", () => {
  Object.assign(ReadingAudio.tuning, { parallel: 2, minProbe: 0.2, paceShare: 0.3, fastPaceBelow: 10 });
  const audio = new ReadingAudio(RATE);
  const first = nextLook(audio).look;
  feed(audio, 0.2);
  const second = nextLook(audio).look;
  const heard = [];
  audio.onTentative = words => heard.push(words.join(" "));
  audio.accept(second, answer(["кот", 0.1], ["сидел", 0.45]), 0.3, () => false);
  audio.accept(first, answer(["кот", 0.1]), 0.5, () => false);
  assert.deepEqual(heard, ["кот сидел"], "the older answer must not move the focus back");
});

test("the closing look is sent once, and again only if its request failed", () => {
  Object.assign(ReadingAudio.tuning, { parallel: 2 });
  const audio = new ReadingAudio(RATE);
  feed(audio, 0.8);
  feed(audio, 1, false);
  let final;
  for (let i = 0; i < 5 && !final; i++) { const look = audio.snapshot(); if (look?.final) final = look; }
  assert.ok(final, "the phrase closed after the pause");
  assert.equal(audio.snapshot(), undefined, "no second decode of the same closing window");
  audio.release(final);
  assert.equal(audio.snapshot()?.final, true);
});

test("an overlapping look is read against the window it was sent with, after the phrase was trimmed", () => {
  // Trim early so the first answer cuts the window while the second look is on its way.
  Object.assign(ReadingAudio.tuning, { parallel: 2, minProbe: 0.2, paceShare: 0.3, minWindow: 1, leftContext: 0.3, fastPaceBelow: 10 });
  const audio = new ReadingAudio(RATE);
  feed(audio, 1.6);
  const first = audio.snapshot() ?? nextLook(audio).look;
  feed(audio, 0.4);
  const second = nextLook(audio).look;
  assert.ok(first && second && first.offset === 0 && second.offset === 0);
  const delivered = [];
  const deliver = text => { delivered.push(text); return true; };
  // A word every 0.45 s; the first answer verifies three and trims the audio before them.
  const words = ["жили", "были", "дед", "да", "баба"].map((word, i) => [word, 0.1 + 0.45 * i]);
  audio.accept(first, answer(...words.slice(0, 4)), 0.3, deliver);
  assert.ok(delivered.length === 1 && /^жили были дед/u.test(delivered[0]), delivered.join(" | "));
  // The second window still starts at 0: its words are the same audio, plus newer ones.
  audio.accept(second, answer(...words), 0.3, deliver);
  assert.equal(delivered.length, 2, "the second answer continues the phrase instead of losing its place");
  assert.ok(delivered[1].startsWith(delivered[0]) && delivered[1].split(" ").length > delivered[0].split(" ").length, delivered.join(" | "));
});

test("one look at a time is still the default for code that does not overlap looks (engine-sim)", () => {
  const audio = new ReadingAudio(RATE);
  const { look } = nextLook(audio);
  assert.ok(look);
  // Serial use: the next look is timed from the answer, never sooner than the last round trip allows.
  audio.accept(look, answer(["кот", 0.1]), 0.8, () => false);
  const { waited } = nextLook(audio);
  assert.ok(waited >= 0.8 * ReadingAudio.tuning.decodeShare - 0.05, `waited ${waited}`);
});

test("looks overlap only while the server answers quickly; a busy server gets one at a time", () => {
  Object.assign(ReadingAudio.tuning, { parallel: 2, overlapBelow: 0.6 });
  const audio = new ReadingAudio(RATE);
  assert.equal(audio.looksAllowed, 2);
  const { look } = nextLook(audio);
  audio.accept(look, answer(["кот", 0.1]), 1.4, () => false);
  assert.equal(audio.looksAllowed, 1, "a slow answer: the next look waits for it");
  feed(audio, 1.5);
  audio.accept(audio.snapshot() ?? nextLook(audio).look, answer(["кот", 0.1]), 0.35, () => false);
  assert.equal(audio.looksAllowed, 2);
});

test("a reader going word by word keeps the release cadence; a fast reader gets the quicker looks", () => {
  const lookInGap = () => {
    const audio = new ReadingAudio(RATE);
    assert.ok(nextLook(audio).look);
    feed(audio, 0.5);
    feed(audio, 0.2, false);
    return audio.snapshot();
  };
  // Default pace (0.48 s a word) is slower than fastPaceBelow: looks stop at 0.16 s of quiet and the
  // pause probe (0.24 s) finds the server free.
  assert.equal(lookInGap(), undefined);
  Object.assign(ReadingAudio.tuning, { fastPaceBelow: 10 });
  assert.ok(lookInGap(), "a fast reader is still looked at through a short gap");
});
