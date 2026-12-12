import { test } from "node:test";
import assert from "node:assert/strict";
import { UtteranceEnd } from "../src/lib/utteranceEnd.ts";

const RATE = 16000;
const limits = { waitForSpeech: 4, endSilence: 0.7, maxSeconds: 6 };

// Deterministic noise, so a failing run can be repeated.
function noise(seed) {
  let state = seed;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 31 - 1; };
}

/** Audio made of parts: [seconds, loudness]. Loudness is the amplitude of a voice-like tone over room hiss. */
function audio(parts, hiss = 0.0015, seed = 7) {
  const random = noise(seed);
  const samples = new Float32Array(Math.round(parts.reduce((sum, [seconds]) => sum + seconds, 0) * RATE));
  let at = 0;
  for (const [seconds, loudness] of parts) {
    const length = Math.round(seconds * RATE);
    for (let i = 0; i < length; i++, at++) {
      samples[at] = random() * hiss + loudness * Math.sin(2 * Math.PI * 180 * at / RATE);
    }
  }
  return samples;
}

/** Feed the audio the way the browser does, in blocks, and stop at the first final state. */
function hear(samples, options = limits, block = 2048) {
  const end = new UtteranceEnd(RATE, options);
  for (let at = 0; at < samples.length && !end.over; at += block) end.push(samples.subarray(at, at + block));
  return end;
}

test("a word said in a quiet room ends the turn shortly after the child stops", () => {
  const end = hear(audio([[1, 0], [0.8, 0.2], [3, 0]]));
  assert.equal(end.state, "ended");
  assert.ok(Math.abs(end.speechStart - 1) <= 0.32, "speech starts near 1 s, got " + end.speechStart);
  assert.ok(Math.abs(end.speechEnd - 1.8) <= 0.1, "speech ends near 1.8 s, got " + end.speechEnd);
  assert.ok(end.seconds >= 2.45 && end.seconds <= 2.75, "closed about 0.7 s after the word, at " + end.seconds);
});

test("a short pause inside a sentence does not end the turn", () => {
  const end = hear(audio([[0.6, 0], [0.7, 0.15], [0.45, 0], [0.9, 0.18], [3, 0]]));
  assert.equal(end.state, "ended");
  assert.ok(end.speechEnd > 2.5, "both parts were heard, speech ends at " + end.speechEnd);
});

test("nobody speaks: the turn is silent once the wait runs out", () => {
  const end = hear(audio([[6, 0]]));
  assert.equal(end.state, "silent");
  assert.ok(end.seconds >= 4 && end.seconds < 4.2);
});

test("a tap on the phone or the click of the microphone is not speech", () => {
  const end = hear(audio([[0.06, 0.5], [1, 0], [0.04, 0.6], [5, 0]]));
  assert.equal(end.state, "silent");
});

test("a child who keeps talking is cut at the longest turn", () => {
  const end = hear(audio([[0.5, 0], [8, 0.2]]));
  assert.equal(end.state, "full");
  assert.ok(end.seconds >= 6 && end.seconds < 6.2);
});

test("in a noisy room the turn still ends after the child's louder voice", () => {
  // Room noise above the voice threshold (a TV): by loudness alone it would never be quiet.
  const end = hear(audio([[1, 0], [1, 0.3], [4, 0]], 0.04), { ...limits, maxSeconds: 9 });
  assert.equal(end.state, "ended");
  assert.ok(end.seconds < 3.2, "closed soon after the voice, at " + end.seconds);
});

test("a quiet voice on a quiet microphone is still heard", () => {
  const end = hear(audio([[0.8, 0], [0.7, 0.004], [2, 0]], 0.0002));
  assert.equal(end.state, "ended");
});

test("a click during the closing pause does not keep the microphone open", () => {
  const end = hear(audio([[0.6, 0], [0.7, 0.2], [0.3, 0], [0.02, 0.4], [2, 0]]));
  assert.equal(end.state, "ended");
  assert.ok(end.seconds < 2.2, "closed at " + end.seconds);
});

test("the block size of the browser does not change the answer", () => {
  const samples = audio([[1, 0], [0.8, 0.2], [3, 0]]);
  const states = [128, 2048, 4096, 8000].map(block => { const end = hear(samples, limits, block); return [end.state, end.speechEnd.toFixed(2)].join(); });
  assert.equal(new Set(states).size, 1, states.join(" | "));
});

test("the noise floor is learnt from the first 300 ms and a turn starts at three times it", async () => {
  const { MIN_START, START_OVER_FLOOR } = await import("../src/lib/utteranceEnd.ts");
  const end = hear(audio([[0.35, 0]], 0.03));
  // Uniform hiss of amplitude a has an RMS of a/√3.
  assert.ok(Math.abs(end.floor - 0.03 / Math.sqrt(3)) < 0.004, "floor near the hiss, got " + end.floor);
  assert.equal(end.startThreshold, Math.max(MIN_START, end.floor * START_OVER_FLOOR));
  const quiet = hear(audio([[0.35, 0]], 0));
  assert.equal(quiet.startThreshold, MIN_START, "digital silence still needs a real sound");
});

test("a fan or a TV alone never starts a turn, however loud", () => {
  for (const hiss of [0.004, 0.03, 0.12]) {
    const end = hear(audio([[6, 0]], hiss, 11));
    assert.equal(end.state, "silent", "hiss " + hiss);
  }
});

test("over a steady fan the child's voice starts and ends the turn", () => {
  const end = hear(audio([[1, 0], [1.2, 0.25], [3, 0]], 0.06), { ...limits, maxSeconds: 9 });
  assert.equal(end.state, "ended");
  assert.ok(Math.abs(end.speechStart - 1) <= 0.35, "speech starts near 1 s, got " + end.speechStart);
  assert.ok(end.seconds < 3.4, "closed soon after the voice, at " + end.seconds);
});

test("a child who talks the moment the microphone opens keeps their first words", () => {
  const end = hear(audio([[1.2, 0.2], [0.35, 0], [0.8, 0.2], [3, 0]]));
  assert.equal(end.state, "ended");
  assert.ok(end.speechStart <= 0.05, "the turn starts at the beginning, got " + end.speechStart);
  assert.ok(Math.abs(end.speechEnd - 2.35) <= 0.1, "speech ends near 2.35 s, got " + end.speechEnd);
});

test("a room that slowly gets louder does not start a turn on its own", () => {
  const random = noise(5);
  const samples = new Float32Array(6 * RATE);
  for (let i = 0; i < samples.length; i++) samples[i] = random() * (0.002 + 0.02 * i / samples.length);
  assert.equal(hear(samples).state, "silent");
});

test("a tickle may pause a quiet turn but never a voice onset or a thinking pause", () => {
  const turn = new UtteranceEnd(RATE, limits);
  turn.push(audio([[.5, 0]]));
  assert.equal(turn.waitingQuietly, true);
  turn.push(audio([[.02, .09]]));
  assert.equal(turn.state, "waiting");
  assert.equal(turn.waitingQuietly, false);
  turn.push(audio([[.04, 0]]));
  assert.equal(turn.waitingQuietly, false);
  turn.push(audio([[.5, .09], [.4, 0]]));
  assert.equal(turn.state, "speaking");
  assert.equal(turn.waitingQuietly, false);
  turn.push(audio([[1, 0]]));
  assert.equal(turn.waitingQuietly, false);
});

test("a quiet frame in the middle of microphone calibration does not release a voice onset", () => {
  const turn = new UtteranceEnd(RATE, limits);
  turn.push(audio([[.1, .1], [.02, 0]], 0));
  assert.equal(turn.waitingQuietly, false);
});
