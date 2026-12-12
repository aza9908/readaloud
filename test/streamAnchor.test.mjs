// The app's side of native GigaAM streaming: ReadingAudio's stream looks (phrase audio a chunk at a time,
// stream words after the verified ones move the focus with their times, an older answer never overrides a
// newer one) and ServerReading's seam-free resampling of chunks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ReadingAudio } from "../src/lib/readingAudio.ts";

import { streamPcm, toPcm16 } from "../src/lib/recordWave.ts";

const RATE = 16000;
const loud = seconds => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => Math.sin(i * 0.3) * 0.2 + Math.sin(i * 0.05) * 0.1);
const empty = { text: "", tokens: [], timestamps: [] };

function reader() {
  const audio = new ReadingAudio(RATE);
  const heard = [];
  audio.onTentative = (words, settle, timing) => heard.push({ words, settle, timing });
  return { audio, heard };
}

/** Feed audio until a window look is due and answer it with `result`. */
function look(audio, result) {
  let snapshot = audio.snapshot();
  for (let i = 0; !snapshot && i < 40; i++) { audio.push(loud(0.05)); snapshot = audio.snapshot(); }
  assert.ok(snapshot, "a window look is due");
  audio.accept(snapshot, result, 0.2, () => true);
  return snapshot;
}

test("no stream until a reading answer says so; then the phrase from its start, a chunk at a time", () => {
  const { audio } = reader();
  audio.push(loud(0.6));
  assert.equal(audio.streamSnapshot(), undefined, "the server has not said it streams");
  look(audio, { ...empty, stream: 0.32 });
  assert.equal(audio.streamChunk, 0.32);
  const first = audio.streamSnapshot();
  assert.ok(first);
  assert.equal(first.offset, 0, "the first stream look carries the phrase from its start");
  assert.ok(first.samples.length >= 0.6 * RATE, "everything said so far");
  assert.equal(audio.streamSnapshot(), undefined, "less than a chunk of new audio");
  audio.push(loud(0.34));
  const second = audio.streamSnapshot();
  assert.equal(second.offset, first.offset + first.samples.length, "the next look starts where the last one ended");
  assert.equal(second.id, first.id, "same phrase");
  audio.streamTaken(second, second.offset + second.samples.length - 5);
  audio.push(loud(0.34));
  assert.equal(audio.streamSnapshot().offset, second.offset + second.samples.length - 5, "a resampler that used fewer samples continues from there");
});

test("stream words after the verified ones move the focus, with times on the reader's clock", () => {
  const { audio, heard } = reader();
  audio.push(loud(1.2));
  const window = look(audio, { ...empty, stream: 0.32 });
  audio.push(loud(0.5));
  const snapshot = audio.streamSnapshot();
  const item = snapshot.utterance;
  const windowEnd = window.end;
  item.reading.closed = [{ text: "мама", start: 0.1, end: 0.42 }];
  heard.length = 0;
  audio.acceptStream(snapshot, { words: [["мама", 0.08, 0.44], ["мыла", 0.48, 0.8], ["ра", 0.84, 0.92]], heard: windowEnd + 0.3 });
  assert.equal(heard.length, 1);
  assert.deepEqual(heard[0].words, ["мыла", "ра"], "the verified word is not heard again; the unfinished last word is kept");
  const start = item.start / RATE;
  assert.ok(Math.abs(heard[0].timing.base - (start + 0.42)) < 1e-9, "anchored after the last verified word");
  assert.deepEqual(heard[0].timing.starts.map(t => +(t - start).toFixed(3)), [0.48, 0.84]);
  assert.deepEqual(heard[0].timing.ends.map(t => +(t - start).toFixed(3)), [0.8, 0.92]);
  // An older stream answer (it heard less of the phrase) may move the focus, but its times do not anchor.
  audio.acceptStream(snapshot, { words: [["мама", 0.08, 0.44], ["мыла", 0.48, 0.8]], heard: windowEnd + 0.1 });
  assert.equal(heard.length, 2);
  assert.deepEqual(heard[1].words, ["мыла"]);
  assert.equal(heard[1].timing, undefined);
});

test("a window answer that heard less than the stream moves the focus but does not anchor it", () => {
  const { audio, heard } = reader();
  audio.push(loud(0.6));
  look(audio, { ...empty, stream: 0.32 });
  const snapshot = audio.streamSnapshot();
  audio.acceptStream(snapshot, { words: [["мама", 0.1, 0.4]], heard: 5 });
  const before = heard.length;
  audio.push(loud(0.4));
  look(audio, { text: "мама", tokens: ["мама"], timestamps: [0.1] });
  assert.equal(heard.length, before + 1);
  assert.equal(heard[heard.length - 1].timing, undefined, "the window ended before what the stream had heard: no anchor");
});

test("the next stream look waits for the server's next chunk", () => {
  const { audio } = reader();
  audio.push(loud(0.6));
  look(audio, { ...empty, stream: 0.32 });
  const first = audio.streamSnapshot();
  const end = first.offset + first.samples.length;
  audio.acceptStream(first, { words: [], heard: 0.32, next: end + 4000 });
  audio.push(loud(0.2));
  assert.equal(audio.streamSnapshot(), undefined, "0.2 s more is not yet the 0.25 s the next chunk needs");
  audio.push(loud(0.06));
  assert.ok(audio.streamSnapshot(), "sent as soon as the chunk is complete");
});

test("a lost stream stops for that phrase only; a phrase that is no longer read is ignored", () => {
  const { audio, heard } = reader();
  audio.push(loud(0.6));
  look(audio, { ...empty, stream: 0.32 });
  const snapshot = audio.streamSnapshot();
  audio.streamFailed(snapshot);
  audio.push(loud(0.5));
  assert.equal(audio.streamSnapshot(), undefined, "the phrase streams no more");
  audio.reset();
  const count = heard.length;
  audio.acceptStream(snapshot, { words: [["мама", 0.1, 0.4]], heard: 9 });
  assert.equal(heard.length, count, "an answer for a phrase that is gone changes nothing");
});

test("chunks resampled from 44.1 kHz join without a seam (same samples as the whole window)", () => {
  const rate = 44100;
  const signal = Float32Array.from({ length: rate }, (_, i) => Math.sin(i * 0.01) * 0.5);
  const whole = toPcm16(signal, rate);
  const parts = [];
  let offset = 0, sent = 0;
  for (const cut of [3001, 7919, 14111, 22050, rate]) {
    const { pcm, consumed } = streamPcm(signal.subarray(offset, cut), offset, sent, rate);
    parts.push(...pcm);
    sent += pcm.length;
    offset = consumed;
  }
  assert.ok(whole.length - parts.length <= 1);
  assert.deepEqual(parts, Array.from(whole.subarray(0, parts.length)));
});
