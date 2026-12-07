const test = require("node:test");
const assert = require("node:assert/strict");
const { prependContext, stripContext, timedWords, sessionTail, SessionContext, GAP_SECONDS } = require("../context");
const { estimateF0, shiftPitch, pitchSetting, normalizePitch } = require("../pitch");
const { eligible, disputedWord, wordSpan, ctcScores, decide, verifySetting, rewriteWord, editDistance } = require("../verify");

const RATE = 16000;
/** A voiced vowel-like tone at f0 Hz with a few harmonics. */
function voice(f0, seconds, level = 0.3) {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    out[i] = level * (Math.sin(2 * Math.PI * f0 * t) + 0.5 * Math.sin(4 * Math.PI * f0 * t) + 0.25 * Math.sin(6 * Math.PI * f0 * t)) / 1.75;
  }
  return out;
}

test("context goes before the window with a gap, and its words are dropped by their timestamps", () => {
  const window = new Float32Array(RATE);
  const context = new Float32Array(RATE / 2);
  const joined = prependContext(window, context);
  assert.equal(joined.samples.length, window.length + context.length + Math.round(GAP_SECONDS * RATE));
  assert.equal(joined.offset, 0.5 + GAP_SECONDS);
  // "вот" is the context (emitted at 0.30 s, its last piece late at 0.70 s), "кот сидел" the window.
  const decoded = {
    text: "вот кот сидел",
    tokens: ["в", "от", " ", "к", "от", " ", "си", "дел"],
    timestamps: [0.12, 0.70, 0.74, 0.92, 1.0, 1.2, 1.24, 1.36],
  };
  const stripped = stripContext(decoded, joined.offset);
  assert.equal(stripped.text, "кот сидел");
  assert.deepEqual(stripped.tokens, ["к", "от", " ", "си", "дел"]);
  assert.deepEqual(stripped.timestamps, [0.26, 0.34, 0.54, 0.58, 0.7]);
  // Nothing prepended: the answer is untouched.
  assert.equal(stripContext(decoded, 0), decoded);
  assert.equal(prependContext(window, undefined).offset, 0);
});

test("a word emitted just after the join still counts as context; only words of the window remain", () => {
  const offset = 0.66;
  const late = stripContext({ text: "вот кот", tokens: ["вот", " ", "кот"], timestamps: [0.69, 0.7, 0.95] }, offset);
  assert.equal(late.text, "кот");
  const onlyContext = stripContext({ text: "вот", tokens: ["вот"], timestamps: [0.3] }, offset);
  assert.equal(onlyContext.text, "");
  assert.deepEqual(onlyContext.tokens, []);
  // Words that start with a space piece (other vocabularies) are grouped the same way.
  assert.deepEqual(timedWords([" вот", " кот", "ик"], [0.1, 0.8, 0.9]).map(word => [word.first, word.last]), [[0, 0], [1, 2]]);
});

test("the session keeps only the end of the last word heard, for a short time, in memory", () => {
  let now = 0;
  const memory = new SessionContext(() => now);
  const window = new Float32Array(2 * RATE);
  window.set(voice(220, 0.5), Math.round(1.1 * RATE));
  memory.remember(window, { tokens: ["к", "от"], timestamps: [1.15, 1.3] });
  const tail = memory.recent();
  assert.ok(tail.length >= 0.4 * RATE && tail.length <= 0.9 * RATE, String(tail.length));
  // Silence or an empty answer does not replace it.
  memory.remember(new Float32Array(RATE), { tokens: [], timestamps: [] });
  assert.equal(memory.recent(), tail);
  now += 31000;
  assert.equal(memory.recent(), undefined);
  assert.equal(sessionTail(new Float32Array(RATE), { tokens: ["а"], timestamps: [0.2] }), undefined);
});

test("F0 is estimated on voiced frames; only a high voice triggers the pitch shift, which keeps the length", () => {
  const child = voice(300, 0.8), adult = voice(120, 0.8), woman = voice(210, 0.8);
  assert.ok(Math.abs(estimateF0(child) - 300) < 12, String(estimateF0(child)));
  assert.ok(Math.abs(estimateF0(adult) - 120) < 6, String(estimateF0(adult)));
  assert.equal(estimateF0(new Float32Array(RATE)), 0);
  const lowered = shiftPitch(child, -3);
  assert.equal(lowered.length, child.length);
  const expected = 300 * 2 ** (-3 / 12);
  assert.ok(Math.abs(estimateF0(lowered) - expected) < 15, String(estimateF0(lowered)));
  const setting = pitchSetting("auto");
  assert.deepEqual(setting, { semitones: 3, above: 235 });
  assert.deepEqual(pitchSetting("auto:2:250"), { semitones: 2, above: 250 });
  assert.equal(pitchSetting("0"), undefined);
  assert.equal(pitchSetting(undefined), undefined);
  assert.equal(normalizePitch(child, setting).shifted, -3);
  assert.equal(normalizePitch(woman, setting).shifted, 0);
  assert.equal(normalizePitch(adult, setting).samples, adult);
  assert.equal(normalizePitch(child, undefined).samples, child);
});

test("only a near miss of the cursor word is eligible for a second opinion", () => {
  assert.equal(editDistance("волку", "воку"), 1);
  assert.equal(eligible("воку", "волку"), true);
  assert.equal(eligible("балых", "балық"), true);
  assert.equal(eligible("тапқан", "тапқанын"), true);
  assert.equal(eligible("кит", "кот"), true);       // same first letter, same length: the model decides
  assert.equal(eligible("волку", "волку"), false);  // already right
  assert.equal(eligible("собака", "волку"), false); // a different word
  assert.equal(eligible("", "волку"), false);
  assert.equal(eligible("ел", "белка"), false);
  const words = text => text.split(" ").map((word, i) => ({ text: word, start: 0.2 + i * 0.5 }));
  // expect = [previous page word, cursor word, ...], at = 1.
  assert.equal(disputedWord(words("воку"), ["серому", "волку", "сказала"], 1), 0);
  assert.equal(disputedWord(words("серому воку"), ["серому", "волку", "сказала"], 1), 1);
  assert.equal(disputedWord(words("белому воку"), ["серому", "волку", "сказала"], 1), -1); // not at the cursor's place
  assert.equal(disputedWord(words("волку воку"), ["серому", "волку"], 1), -1);             // the word is already there
  assert.equal(disputedWord(words("воку"), ["серому", "волку"], undefined), -1);           // an older app: no cursor index
  assert.equal(disputedWord(words("воку"), ["волку"], 0), 0);
  const span = wordSpan(words("серому воку"), 1, 1.5);
  assert.deepEqual({ from: +span.from.toFixed(3), to: span.to }, { from: 0.4, to: 1.5 });
});

/** Log-probability frames from a per-frame list of the dominant token (others share the rest). */
function frames(sequence, vocabulary, peak = 0.9) {
  const data = new Float32Array(sequence.length * vocabulary);
  sequence.forEach((token, t) => {
    for (let v = 0; v < vocabulary; v++) data[t * vocabulary + v] = Math.log(v === token ? peak : (1 - peak) / (vocabulary - 1));
  });
  return data;
}

test("the CTC check fits the expected word on its own audio and refuses a different word", () => {
  // Vocabulary: 0 blank, 1 к, 2 о, 3 т, 4 и.
  const V = 5, blank = 0;
  const said = frames([0, 1, 1, 0, 2, 0, 3, 0], V); // "кот"
  const kot = ctcScores(said, 8, V, blank, [1, 2, 3]);
  const kit = ctcScores(said, 8, V, blank, [1, 4, 3]);
  assert.ok(Math.abs(kot.forced - kot.free) < 1e-6, "the word said costs nothing over the free path");
  assert.ok(kit.forced < kot.forced - 3, "a different vowel costs several nats");
  // Free stretches around the word absorb other speech.
  const padded = frames([4, 4, 0, 1, 0, 2, 3, 0, 4], V);
  const inside = ctcScores(padded, 9, V, blank, [1, 2, 3]);
  assert.ok(inside.free - inside.forced < 1e-6);
  // A word longer than the frames cannot fit.
  assert.equal(ctcScores(said, 2, V, blank, [1, 2, 3]), undefined);
  // Repeated letters need a blank between them.
  const double = frames([1, 0, 1], V);
  assert.ok(ctcScores(double, 3, V, blank, [1, 1]).forced > ctcScores(frames([1, 1, 1], V), 3, V, blank, [1, 1]).forced);
});

test("the decision accepts a small loss per letter, refuses when the heard word fits clearly better", () => {
  const setting = { perLetter: 0.6, margin: 1 };
  assert.equal(decide({ free: -10, forced: -11 }, { free: -10, forced: -10.5 }, 5, setting).verified, true);
  assert.equal(decide({ free: -10, forced: -14 }, undefined, 5, setting).verified, false);         // 0.8 per letter
  assert.equal(decide({ free: -10, forced: -11 }, { free: -10, forced: -10 }, 5, { perLetter: 0.6, margin: 0.5 }).verified, false);
  assert.equal(decide(undefined, undefined, 5, setting).verified, false);
  assert.deepEqual(verifySetting(undefined, { perLetter: 0.6, margin: 1 }), { perLetter: 0.6, margin: 1 });
  assert.deepEqual(verifySetting("0.8:2"), { perLetter: 0.8, margin: 2 });
  assert.equal(verifySetting("0"), undefined);
});

test("a verified word is respelled as the page word with its first timestamp", () => {
  const result = { text: "серому воку", tokens: ["се", "ро", "му", " ", "во", "ку"], timestamps: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6] };
  const words = timedWords(result.tokens, result.timestamps);
  const fixed = rewriteWord(result, words, 1, "волку");
  assert.equal(fixed.text, "серому волку");
  assert.deepEqual(fixed.tokens, ["се", "ро", "му", " ", "волку"]);
  assert.deepEqual(fixed.timestamps, [0.1, 0.2, 0.3, 0.4, 0.5]);
});
