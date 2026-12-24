// Live reading on the speech server: looks at the phrase overlap (the next leaves while the last is
// decoded), and their answers must still move the cursor in order and from the right audio.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transform } from "esbuild";
import { VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";
import { MAX_PENDING_SECONDS, ReadingAudio } from "../src/lib/readingAudio.ts";
import { expectedWords } from "../src/lib/expectedWords.ts";
import { pcm16Base64, toPcm16 } from "../src/lib/recordWave.ts";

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
  audio.accept(first, answer(["кот", 0.1]), 1.5, () => false);
  assert.deepEqual(heard, ["кот сидел"], "the older answer must not move the focus back");
  assert.equal(audio.looksAllowed, 2, "late look must not replace the newest round trip");
  audio.reset();
  nextLook(audio);
  audio.accept(second, answer(["кот", 0.1]), 2.5, () => false);
  assert.equal(audio.looksAllowed, 2, "the previous page cannot throttle the new one");
});

// Run the live client with a controllable microphone and network. The audio
// segmentation, PCM conversion and delta requests are the ones used by the app.
async function liveReader(t, frame, platform = {}) {
  const source = readFileSync(new URL("../src/lib/serverReading.ts", import.meta.url), "utf8");
  const { code } = await transform(source, { loader: "ts", format: "cjs" });
  const calls = [], failures = [], heard = [];
  const processor = { connect() {}, disconnect() {} };
  const prepareWaveRecorder = () => ({
    audioWorklet: platform.worklet, sampleRate: RATE, state: "running", close: async () => {},
    createScriptProcessor: () => processor, createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
  });
  function transcribeReading(language, body, signal) {
    if (!body.id) return Promise.resolve(answer());
    const pending = Promise.withResolvers();
    calls.push({ ...pending, body, signal });
    return pending.promise;
  }
  const imports = {
    "./readerMicrophone.worklet.js?worker&url": "", "./expectedWords": { expectedWords }, "./readingAudio": { MAX_PENDING_SECONDS, ReadingAudio },
    "./recordWave": { pcm16Base64, toPcm16, prepareWaveRecorder }, "./speechService": { transcribeReading },
    "./audioSession": { useForRecording() {} },
    "./readingStream": { ReadingStream: platform.Stream },
  };
  const module = { exports: {} };
  runInNewContext(code, {
    // Keep Promise.race in the same realm as the fake transport. Assimilating
    // a foreign promise adds a microtask and changes response/abort ordering.
    module, require: name => imports[name], crypto, AbortController, Promise, performance: platform.clock ?? performance,
    window: Object.assign(platform.events ?? {}, { setTimeout, clearTimeout }),
    AudioWorkletNode: platform.worklet ? class {} : undefined,
    navigator: { connection: platform.connection, mediaDevices: { getUserMedia: async () => {
      await platform.permission?.();
      const tracks = platform.track ? [platform.track] : [];
      return { getTracks: () => tracks, getAudioTracks: () => tracks };
    } } },
  });
  const client = new module.exports.ServerReading(platform.language ?? "ru");
  t.after(() => client.stop());
  await client.start({
    frame, hint: platform.hint, preferLocalHints: platform.preferLocalHints, localHints: platform.localHints, resetHint: platform.resetHint, connection: platform.status, ready() {}, failed: message => failures.push(message),
    retrying: platform.retrying, transcript: platform.transcript ?? (text => heard.push(text)), tentative: words => heard.push(words.join(" ")),
  });
  const speak = (seconds, loud) => feed({ push: block => processor.onaudioprocess({ inputBuffer: { getChannelData: () => block } }) }, seconds, loud);
  return { client, calls, failures, heard, speak };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

for (const [language, word] of [["ru", "бабушка"], ["kk", "кітап"], ["en", "winter"]]) {
  test(language + ": an instant route change replays a final once, even when both answers arrive together", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const events = new EventTarget(), cursor = new VerifiedReadingCursor(), verified = [];
    cursor.setPage([word, word], 0, language);
    const { calls, speak, failures } = await liveReader(t, undefined, {
      language, events, transcript(...args) { verified.push(args[0]); return cursor.confirm(...args).accepted; },
    });
    speak(.18);
    speak(1, false);
    assert.equal(calls.length, 1);
    // The response is already queued as a microtask when the radio changes.
    calls[0].resolve(answer([word, .02]));
    events.dispatchEvent(new Event("offline"));
    events.dispatchEvent(new Event("online"));
    await settle();
    assert.equal(cursor.cursor, 0);
    assert.equal(calls.length, 2, "recover without waiting for another microphone block");
    assert.equal(calls[1].body.pcm, calls[0].body.pcm);
    calls[1].resolve(answer([word, .02]));
    await settle();
    assert.deepEqual(verified, [word]);
    assert.equal(cursor.cursor, 1);
    t.mock.timers.tick(1000);
    assert.equal(calls.length, 2);
    assert.deepEqual(failures, []);
  });

  test(language + ": a guide pause, a page turn and microphone loss retire all previous speech", async t => {
    const track = { stop() { this.stopped = true; } };
    const { client, calls, speak, heard, failures } = await liveReader(t, undefined, { language, track });
    const phrase = () => { speak(.18); speak(1, false); };
    phrase();
    client.pauseInput(true);
    assert.ok(calls[0].signal.aborted);
    phrase();
    assert.equal(calls.length, 1, "guide audio is excluded");
    client.pauseInput(false);
    phrase();
    client.resetReading();
    phrase();
    await settle();
    assert.ok(calls[1].signal.aborted);
    assert.equal(calls.length, 3);
    track.onended();
    assert.ok(track.stopped && calls[2].signal.aborted);
    for (const call of calls) call.resolve(answer([word, .02]));
    await settle();
    assert.deepEqual(heard, []);
    assert.equal(failures.length, 1);
  });
}

test("a microphone that stops delivering blocks after startup cannot leave a live cursor stuck", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const track = { stop() { this.stopped = true; } };
  const { speak, calls, failures } = await liveReader(t, undefined, { track });
  speak(.12);
  t.mock.timers.tick(3300);
  t.mock.timers.tick(3300);
  assert.ok(track.stopped);
  assert.equal(failures.length, 1);
  assert.equal(calls.length, 0);
});

test("muting cancels the old phrase, resuming accepts only newly recorded speech", async t => {
  const track = { stop() {} };
  const { speak, calls, failures, heard } = await liveReader(t, undefined, { track });
  speak(.18);
  speak(1, false);
  track.onmute();
  assert.ok(calls[0].signal.aborted);
  speak(1);
  speak(1, false);
  calls[0].resolve(answer(["первое", .02]));
  await settle();
  assert.equal(calls.length, 1);
  track.onunmute();
  speak(.18);
  speak(1, false);
  assert.equal(calls[1].body.prevLength, 0);
  assert.notEqual(calls[1].body.session, calls[0].body.session);
  calls[1].resolve(answer(["второе", .02]));
  await settle();
  assert.deepEqual(heard, ["второе", ""]);
  assert.deepEqual(failures, []);
});

test("a hung microphone worklet falls back to the alternate audio processor", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const started = Promise.withResolvers();
  const reader = liveReader(t, undefined, {
    worklet: { addModule() { started.resolve(); return new Promise(() => {}); } },
  });
  await started.promise;
  await settle();
  t.mock.timers.tick(2300);
  const { calls, speak, failures } = await reader;
  speak(.4);
  assert.equal(calls.length, 1);
  assert.deepEqual(failures, []);
});

test("repeated radio drops cannot keep replaying the same phrase indefinitely", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const events = new EventTarget(), track = { stop() { this.stopped = true; } };
  const { speak, calls, heard, failures } = await liveReader(t, undefined, { events, track });
  speak(.18);
  speak(1, false);
  for (let i = 0; i < 7; i++) {
    events.dispatchEvent(new Event("offline"));
    await settle();
    t.mock.timers.tick(1900);
    events.dispatchEvent(new Event("online"));
    speak(.02, false);
    await settle();
  }
  assert.equal(failures.length, 0);
  assert.equal(calls.length, 8);
  t.mock.timers.tick(800);
  assert.ok(track.stopped);
  assert.equal(failures.length, 1);
  for (const call of calls) call.resolve(answer(["лишнее", .02]));
  await settle();
  assert.deepEqual(heard, []);
  assert.ok(calls.every(call => call.signal.aborted));
});

test("a radio change cannot bypass a queued service refusal or server Retry-After", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const events = new EventTarget();
  const { speak, calls, failures } = await liveReader(t, undefined, { events, clock: Date });
  speak(.18);
  speak(1, false);
  calls[0].reject({ code: "busy", retryAfterMs: 2000 });
  events.dispatchEvent(new Event("offline"));
  events.dispatchEvent(new Event("online"));
  await settle();
  t.mock.timers.tick(1990);
  assert.equal(calls.length, 1);
  t.mock.timers.tick(420);
  assert.equal(calls.length, 2);
  calls[1].reject({ code: "unauthenticated" });
  events.dispatchEvent(new Event("offline"));
  events.dispatchEvent(new Event("online"));
  await settle();
  assert.equal(calls.length, 2);
  assert.deepEqual(failures, ["Обнови страницу, чтобы продолжить чтение."]);
});

test("a failed cellular delta is retried in full and only a verified word moves the cursor", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(["Бабушка", "испекла", "пирог."], 0, "ru");
  const states = [];
  const { speak, calls, failures } = await liveReader(t, undefined, {
    status: state => states.push(state),
    transcript: (...args) => cursor.confirm(...args).accepted,
  });
  speak(.6);
  speak(1, false);
  calls[0].resolve(answer(["бабушка", .1]));
  await settle();
  assert.ok(calls[1].body.keep > 0);
  calls[1].reject(new TypeError("Load failed"));
  await settle();
  assert.equal(cursor.cursor, 0);
  assert.equal(states.at(-1), "slow");
  t.mock.timers.tick(200);
  assert.equal(calls.length, 3);
  const full = calls[2].body;
  assert.equal(full.keep, 0);
  assert.equal(full.prevId, undefined);
  assert.equal(full.session, calls[0].body.session);
  assert.equal(full.pcm, Buffer.concat(calls.slice(0, 2).map(c => Buffer.from(c.body.pcm, "base64"))).toString("base64"));
  calls[2].resolve(answer(["бабушка", .1]));
  await settle();
  assert.equal(cursor.cursor, 1);
  assert.equal(states.at(-1), null);
  assert.deepEqual(failures, []);
});

test("a stalled request drops the optional PCM stream and cannot block or overwrite its retry", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const streams = [], states = [];
  class Stream {
    start() { streams.push(this); }
    push() { assert.ok(!this.stopped); }
    stop() { this.stopped = true; }
  }
  const { client, speak, calls, failures, heard } = await liveReader(t, undefined, {
    Stream, hint() {}, status: state => states.push(state), retrying: () => true,
  });
  speak(.24);
  speak(.36, false);
  assert.equal(calls.length, 1);
  t.mock.timers.tick(1250);
  assert.ok(streams[0].stopped);
  assert.equal(states.at(-1), "slow");
  assert.deepEqual(heard, []);
  t.mock.timers.tick(3000);
  await settle();
  assert.ok(calls[0].signal.aborted);
  t.mock.timers.tick(200);
  assert.equal(calls[1].body.pcm, calls[0].body.pcm);
  calls[1].resolve(answer(["кот", .02]));
  await settle();
  calls[0].resolve(answer(["лишнее", .02]));
  await settle();
  assert.deepEqual(heard, ["кот", ""], "one verified word, then the tentative focus clears");
  assert.deepEqual(failures, []);
  client.resetReading();
  speak(.42);
  assert.equal(streams.length, 1);
  assert.equal(calls.length, 2, "no speculative look while limited");
});

test("a brief offline interval preserves the pending phrase, excludes offline audio and honors stop", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const events = new EventTarget(), states = [];
  const { client, speak, calls, failures, heard } = await liveReader(t, undefined, {
    events, status: state => states.push(state), retrying: () => true,
  });
  speak(.24);
  speak(.36, false);
  events.dispatchEvent(new Event("offline"));
  await settle();
  assert.ok(calls[0].signal.aborted);
  assert.equal(states.at(-1), "offline");
  speak(2);
  speak(1, false);
  t.mock.timers.tick(3000);
  assert.equal(calls.length, 1);
  events.dispatchEvent(new Event("online"));
  assert.equal(calls[1].body.pcm, calls[0].body.pcm);
  calls[1].resolve(answer(["кот", .02]));
  await settle();
  assert.deepEqual(heard, ["кот", ""], "one verified word, then the tentative focus clears");
  assert.equal(calls.length, 2, "offline speech is never submitted");
  assert.equal(states.at(-1), null);
  events.dispatchEvent(new Event("offline"));
  client.stop();
  events.dispatchEvent(new Event("online"));
  t.mock.timers.tick(7000);
  assert.equal(calls.length, 2);
  assert.deepEqual(failures, []);
});

test("slow mobile links skip optional probes, respect service backoff, and stop after a long outage", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const events = new EventTarget();
  const { speak, calls, failures, heard } = await liveReader(t, undefined, {
    clock: Date, events, connection: { effectiveType: "3g" }, hint() {},
  });
  speak(.4);
  assert.equal(calls.length, 0);
  speak(.44);
  speak(1, false);
  calls[0].reject({ code: "busy", retryAfterMs: 2000 });
  await settle();
  events.dispatchEvent(new Event("offline"));
  events.dispatchEvent(new Event("online"));
  t.mock.timers.tick(1950);
  assert.equal(calls.length, 1);
  t.mock.timers.tick(550);
  assert.equal(calls.length, 2);
  events.dispatchEvent(new Event("offline"));
  t.mock.timers.tick(6100);
  events.dispatchEvent(new Event("online"));
  await settle();
  assert.equal(failures.length, 1);
  assert.deepEqual(heard, []);
  assert.equal(calls.length, 2);
});

test("a seek invalidates pending retries and an auth refusal is never replayed", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { client, speak, calls, failures } = await liveReader(t, undefined, { retrying: () => true });
  speak(.24);
  speak(.36, false);
  calls[0].reject(new TypeError("Load failed"));
  await settle();
  client.resetReading();
  t.mock.timers.tick(1000);
  assert.equal(calls.length, 1);
  speak(.24);
  speak(.36, false);
  calls[1].reject({ code: "unauthenticated" });
  await settle();
  t.mock.timers.tick(3000);
  assert.equal(calls.length, 2);
  assert.deepEqual(failures, ["Обнови страницу, чтобы продолжить чтение."]);
});

test("losing the uplink without an offline event gives up after three retries with no credit", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { speak, calls, failures, heard } = await liveReader(t, undefined, { retrying: () => true });
  speak(.24);
  speak(.36, false);
  for (const delay of [180, 700, 2000, 5000]) {
    calls.at(-1).reject(new TypeError("Load failed"));
    await settle();
    t.mock.timers.tick(delay);
  }
  assert.equal(calls.length, 4);
  assert.equal(failures.length, 1);
  assert.deepEqual(heard, []);
});

test("the iOS transport cannot send audio after cancellation or without a session", async () => {
  const source = readFileSync(new URL("../src/lib/speechService.ts", import.meta.url), "utf8");
  const { code } = await transform(source, {
    loader: "ts", format: "cjs", define: { "import.meta.env.VITE_KAZAKH_ASR": '"1"' },
  });
  const key = Promise.withResolvers(), requests = [];
  let session = key.promise;
  const imports = {
    "./appAddress": { bookserOrigin: "https://example.invalid" },
    "./appSession": { sessionKey: () => session },
    "./firebase": {}, "./localData": { LOCAL_DATA: true }, "./platform": { isNativeApp: true },
    "../../server/profanity.mjs": {},
  };
  const module = { exports: {} };
  runInNewContext(code, { module, require: name => imports[name], fetch: async (...args) => {
    requests.push(args);
    return new Response("Unauthorized", { status: 401 });
  } });
  const transcribe = signal => module.exports.transcribeReading("kk", { session: "test", id: 1, pcm: "AAA=", keep: 0, prevLength: 0 }, signal);
  const controller = new AbortController();
  const cancelled = transcribe(controller.signal);
  controller.abort();
  key.resolve("test-session");
  await assert.rejects(cancelled, { name: "AbortError" });
  session = Promise.resolve(null);
  await assert.rejects(transcribe(new AbortController().signal), { code: "unauthenticated" });
  assert.equal(requests.length, 0);
  session = Promise.resolve("test-session");
  await assert.rejects(transcribe(new AbortController().signal), { code: "unauthenticated" });
  assert.equal(requests.length, 1);
  assert.equal(requests[0][1].credentials, "omit");
});

test("worklet loading overlaps microphone permission and a failed module uses the fallback", async t => {
  const order = [];
  const { speak, calls, failures } = await liveReader(t, undefined, {
    permission: async () => { order.push("prompt"); await settle(); order.push("ready"); },
    worklet: { async addModule() { order.push("load"); throw Error("offline"); } },
  });
  assert.deepEqual(order, ["prompt", "load", "ready"]);
  speak(0.4);
  assert.equal(calls.length, 1);
  calls[0].resolve(answer());
  assert.deepEqual(failures, []);
});

test("PCM deltas keep the exact bytes of the full conversion, including fractional rates", () => {
  for (const rate of [16000, 24000, 32000, 44100, 48000, 96000]) {
    const input = Float32Array.from({ length: rate }, (_, i) => Math.sin(i * 0.257));
    const full = toPcm16(input, rate);
    for (const keep of [0, 1, 3799, 9600, full.length]) {
      const delta = toPcm16(input, rate, keep);
      assert.deepEqual(delta, full.subarray(keep));
      assert.equal(pcm16Base64(delta), Buffer.from(full.buffer, keep * 2).toString("base64"));
    }
  }
});

test("a queued probe takes the freed slot immediately and resends the whole window on a cache miss", async t => {
  const { calls, speak, failures } = await liveReader(t);
  speak(1);
  assert.equal(calls.length, 1, "never overlap live looks");
  calls[0].resolve(answer());
  await settle();
  assert.equal(calls.length, 2, "no microphone callback since the reply");
  const [opening, probe] = calls.map(call => call.body);
  const bytes = Buffer.concat([opening, probe].map(body => Buffer.from(body.pcm, "base64")));
  assert.equal(probe.keep, Buffer.from(opening.pcm, "base64").length / 2);
  assert.equal(probe.prevLength, probe.keep);
  assert.equal(bytes.length, RATE * 2);
  calls[1].reject({ code: "resend" });
  await settle();
  const retry = calls[2].body;
  assert.equal(retry.keep, 0);
  assert.equal(retry.prevLength, 0);
  assert.equal(retry.prevId, undefined);
  assert.equal(retry.pcm, bytes.toString("base64"));
  calls[2].resolve(answer());
  assert.deepEqual(failures, []);
});

test("a warmed link gets two earlier probes during speech, never earlier credit on the opening", () => {
  const probeTimes = (warmup, reply) => {
    const audio = new ReadingAudio(RATE);
    audio.noteWarmup(warmup);
    audio.onTentative = () => {};
    const opening = nextLook(audio).look;
    assert.ok(opening.opening);
    audio.accept(opening, answer(["кот", 0.1]), 0.12, () => assert.fail("opening is never credited"));
    const times = [opening.end];
    for (let i = 0; i < 4; i++) {
      const probe = nextLook(audio).look;
      times.push(probe.end);
      audio.accept(probe, answer(), reply, () => false);
    }
    return times.map(time => Math.round(time * 1000));
  };
  assert.deepEqual(probeTimes(0.06, 0.12), [400, 840, 1160, 1480, 1840]);
  assert.deepEqual(probeTimes(0.38, 0.12), [400, 840, 1200, 1560, 1920]);
  const slow = probeTimes(0.06, 0.55);
  assert.ok(slow[2] - slow[1] >= 630, "slow replies restore the normal adaptive backoff");
});

test("a quick response cannot advance into silence or keep the burst after an error", () => {
  const audio = new ReadingAudio(RATE);
  audio.noteWarmup(0.08);
  audio.onTentative = () => {};
  const opening = nextLook(audio).look;
  audio.accept(opening, answer(), 0.1, () => false);
  const regular = nextLook(audio).look;
  audio.accept(regular, answer(), 0.1, () => false);
  feed(audio, 0.28);
  feed(audio, 0.04, false);
  assert.equal(audio.snapshot(), undefined, "keep the normal interval when the voice pauses");
  const next = nextLook(audio).look;
  audio.release(next);
  audio.reset();
  const fresh = nextLook(audio).look;
  assert.equal(fresh.end, .4);
  audio.accept(fresh, answer(), .1, () => false);
  const full = nextLook(audio).look;
  audio.accept(full, answer(), .1, () => false);
  assert.equal(nextLook(audio).look.end, 1.2, "a failed request cancels fast-link timing across seeks");
});

test("a new page starts during a stale decode, and repeated seeks respect the two-look family cap", async t => {
  const { client, calls, failures, heard, speak } = await liveReader(t);
  speak(1);
  client.resetReading();
  speak(1);
  assert.equal(calls.length, 2, "the new page did not wait for the stale look");
  client.resetReading();
  speak(1);
  assert.equal(calls.length, 2, "no third request while two are still decoding");
  calls[0].reject({ code: "resend" });
  await settle();
  assert.ok(calls[0].signal.aborted && calls[1].signal.aborted, "both abandoned pages were cancelled");
  assert.equal(calls.length, 3, "freeing a stale slot immediately drains the new page");
  assert.notEqual(calls[2].body.session, calls[0].body.session, "no full resend for the old page");
  speak(0.02);
  assert.equal(calls.length, 3);
  assert.equal(new Set(calls.map(call => call.body.session)).size, 3);
  for (const { body } of calls) {
    assert.equal(body.id, 1);
    assert.equal(body.prevId, undefined);
    assert.equal(body.prevLength, 0);
    assert.equal(body.keep, 0);
  }
  calls[1].reject({ code: "unauthenticated" });
  calls[2].resolve(answer(["кот", 0.1]));
  await settle();
  assert.deepEqual(failures, []);
  assert.deepEqual(heard, ["кот"]);
  speak(0.6);
  assert.equal(calls[3].body.session, calls[2].body.session);
  assert.equal(calls[3].body.prevId, 1);
  client.stop();
  assert.ok(calls[3].signal.aborted);
  calls[3].reject({ code: "resend" });
  await settle();
  assert.equal(calls.length, 4);
});

test("guide pauses isolate late answers but preserve active server backpressure", async t => {
  const { client, calls, failures, heard, speak } = await liveReader(t);
  speak(1);
  client.pauseInput(true);
  speak(1);
  assert.equal(calls.length, 1);
  client.pauseInput(false);
  speak(1);
  assert.notEqual(calls[1].body.session, calls[0].body.session);
  calls[0].resolve(answer(["эхо", 0.1]));
  calls[1].reject({ code: "busy", retryAfterMs: 10000 });
  await settle();
  client.resetReading();
  speak(1);
  assert.equal(calls.length, 2, "the server's current Retry-After still applies");
  assert.deepEqual(heard, []);
  assert.deepEqual(failures, []);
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

test("stablePrefix removes prepended context and closed words before reaching the focus", async () => {
  const { CtcReading, ReadingPace } = await import("../src/lib/kazakhReadingPace.js");
  const reading = new CtcReading(new ReadingPace(), { contextUntil: 0.6 });
  const result = answer(["да", 0.1], ["дед", 0.7], ["да", 1.2], ["баба", 1.3]);
  const update = reading.read({ ...result, stablePrefix: 3 }, 0, 1.4, 0, false);
  assert.equal(update.text, "дед");
  assert.deepEqual(update.tail, ["да", "баба"]);
  assert.equal(update.stableTail, 1);
  reading.closed = update.verified;
  const overlap = reading.read({ ...answer(["дед", 0.1], ["да", 0.6], ["баба", 0.7]), stablePrefix: 2 }, 0.6, 1.42, 0, false);
  assert.equal(overlap.stableTail, 1);
  assert.equal(reading.read({ ...result, stablePrefix: 99 }, 0, 1.44, 0, false).stableTail, 0);
  assert.equal(reading.read(result, 0, 1.45, 0, false).stableTail, undefined);
});

test("a final holding only previous context never credits that word again", async () => {
  const { CtcReading, ReadingPace } = await import("../src/lib/kazakhReadingPace.js");
  const reading = new CtcReading(new ReadingPace(), { contextUntil: 0.7 });
  assert.equal(reading.read(answer(["the", 0.1]), 0, 1, 0, true).text, "");
  assert.equal(reading.read(answer(["the", 0.1], ["the", 0.8]), 0, 1, 0, true).text, "the");
  reading.closed = [{ text: "the", start: 0.8, end: 0.84 }];
  assert.equal(reading.read(answer(["the", 0.1], ["dog", 0.8]), 0, 1, 0, true).text, "dog");
});

test("a page reset during delivery discards the old audio tail", () => {
  const audio = new ReadingAudio(RATE);
  feed(audio, 1.5);
  const look = audio.snapshot();
  const tail = [];
  audio.onTentative = words => tail.push(words);
  audio.accept(look, answer(["once", 0.1], ["upon", 0.7]), 0.2, () => { audio.reset(); return true; });
  assert.deepEqual(tail, []);
});

const worklet = readFileSync(new URL("../src/lib/readerMicrophone.worklet.js", import.meta.url), "utf8");

// Run the actual processor, including transferred (detached) buffers and the final partial block.
function capture(rate, input, liveReading, receive, alignHops = false) {
  let Processor;
  class AudioWorkletProcessor {
    port = { postMessage(data, transfer) { receive(structuredClone(data, { transfer })); } };
  }
  runInNewContext(worklet, {
    sampleRate: rate, AudioWorkletProcessor,
    registerProcessor(name, ctor) {
      assert.equal(name, "bookser-reading-input");
      Processor = ctor;
    },
  });
  const processor = new Processor(liveReading ? { processorOptions: { liveReading: true, alignHops } } : {});
  for (let i = 0; i < input.length; i += 128) processor.process([[input.subarray(i, i + 128)]]);
  processor.port.onmessage({ data: "finish" });
  processor.port.onmessage({ data: "finish" });
  assert.equal(processor.process([]), false);
}

test("live microphone batches stay within one render quantum of 8 ms and preserve every sample", () => {
  for (const rate of [16000, 24000, 32000, 44100, 48000, 96000]) {
    const input = Float32Array.from({ length: rate + 23 }, (_, i) => i / rate);
    const output = new Float32Array(input.length);
    let count = 0, messages = 0, finished = 0;
    capture(rate, input, true, block => {
      if (block === "finished") { finished++; return; }
      assert.equal(finished, 0);
      // Round to the nearest quantum. Two at 24 kHz take 10.67 ms.
      assert.ok(block.length <= rate * 0.008 + 64, rate + " Hz");
      output.set(block, count);
      count += block.length;
      messages++;
    });
    assert.equal(finished, 1);
    assert.equal(count, input.length);
    assert.deepEqual(output, input);
    assert.ok(messages <= 130, "avoid one message per 128-sample quantum at high rates");
  }
});

test("smaller blocks deliver identical syllable decisions and 20 ms recognition frames sooner", () => {
  const rate = 48000;
  const samples = Float32Array.from({ length: rate * 2 }, (_, i) =>
    i % 19200 < 9600 ? 0 : 0.25 * Math.sin(2 * Math.PI * 440 * i / rate));
  function run(live) {
    const audio = new ReadingAudio(rate);
    const nuclei = [], delay = [], levels = [];
    let sent = 0;
    audio.tracker.onNucleus = n => { nuclei.push(n); delay.push(sent / rate - n.at); };
    audio.onLevel = rms => levels.push(rms);
    capture(rate, samples, live, block => {
      if (block === "finished") return;
      if (!sent) assert.equal(block.length, live ? 384 : 1024);
      sent += block.length;
      audio.push(block);
    });
    return { nuclei, delay, levels };
  }
  const old = run(false), live = run(true);
  assert.ok(live.nuclei.length >= 4);
  assert.deepEqual(live.nuclei, old.nuclei);
  assert.deepEqual(live.levels, old.levels);
  assert.ok(Math.max(...live.delay) <= 0.008);
  assert.ok(Math.max(...old.delay) > 0.01);
});

test("one opening look can light up words without advancing the verification window", () => {
  for (const pair of [["села", "птица"], ["қонды", "құс"], ["little", "bird"]]) {
    const audio = new ReadingAudio(RATE);
    const heard = [];
    audio.onTentative = (words, _, timing) => heard.push({ words, timing });
    const first = nextLook(audio).look;
    assert.equal(first.opening, true);
    assert.equal(first.end, 0.4);
    const probe = answer([pair[0], 0], [pair[1], 0.22]);
    const verify = () => assert.fail("a short result cannot credit a word or count as prior verification");
    audio.accept(first, probe, 0.23, verify);
    assert.deepEqual(heard[0].words, pair);
    assert.equal(heard[0].timing.opening, true);
    const regular = nextLook(audio).look;
    assert.equal(regular.end, 0.84);
    assert.equal(regular.opening, false);
    audio.accept(regular, probe, 0.28, verify);
    assert.deepEqual(heard[1].words, pair);
    assert.equal(heard[1].timing.opening, undefined);
  }
});

test("a pause, stale short answer or slow link cannot keep requesting opening looks", () => {
  const audio = new ReadingAudio(RATE);
  const heard = [];
  audio.onTentative = words => heard.push(words);
  feed(audio, 0.26);
  feed(audio, 0.16, false);
  assert.equal(audio.snapshot(), undefined);
  feed(audio, 0.08, false);
  const pause = audio.snapshot();
  assert.ok(pause.pause && !pause.opening);
  audio.accept(pause, answer(), 0.7, () => false);
  audio.reset();
  assert.equal(nextLook(audio).look.end, 0.84, "skip opening on a slow link");
  const fresh = new ReadingAudio(RATE);
  fresh.onTentative = words => heard.push(words);
  const peek = nextLook(fresh).look;
  fresh.reset();
  heard.length = 0;
  fresh.accept(peek, answer(["старая", 0.1]), 0.1, () => assert.fail());
  assert.deepEqual(heard, []);
});

test("an opening timeout leaves the first verification request independent and on schedule", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { calls, failures, speak } = await liveReader(t);
  speak(0.4);
  assert.equal(calls.length, 1);
  calls[0].signal.addEventListener("abort", () => calls[0].reject(new Error("aborted")));
  t.mock.timers.tick(400);
  await settle();
  assert.ok(calls[0].signal.aborted);
  assert.deepEqual(failures, []);
  speak(0.44);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.prevLength, 0);
  assert.equal(calls[1].body.keep, 0);
  assert.equal(Buffer.from(calls[1].body.pcm, "base64").length, RATE * 0.84 * 2);
  calls[1].resolve(answer());
  await settle();
});

test("live word timing runs on 10 ms microphone frames, excluding Shyraq and retired captures", async t => {
  const frames = [];
  const { client, speak } = await liveReader(t, (...frame) => frames.push(frame));
  speak(.2);
  assert.equal(frames.length, 20);
  assert.equal(frames[19][3], .2);
  client.pauseInput(true);
  speak(.2);
  assert.equal(frames.length, 20);
  client.pauseInput(false);
  speak(.2);
  assert.equal(frames.length, 40);
  assert.equal(frames[39][3], .4);
  client.stop();
  assert.equal(frames.length, 40);
});

test("a newly guessed word with right context is not verified without server agreement", async () => {
  const { CtcReading, ReadingPace } = await import("../src/lib/kazakhReadingPace.js");
  const reading = new CtcReading(new ReadingPace());
  const guess = answer(["the", .12], ["chair", .6], ["was", .94]);
  for (const stablePrefix of [0, -1, 4, 1.5]) {
    const r = reading.read({ ...guess, stablePrefix }, 0, 1.3, 0, false);
    assert.equal(r.verified, undefined);
    assert.equal(r.stableTail, 0);
  }
  const agreed = reading.read({ ...guess, stablePrefix: 1 }, 0, 1.4, 0, false);
  assert.equal(agreed.text, "the");
  assert.deepEqual(agreed.tail, ["chair", "was"]);
  assert.equal(agreed.stableTail, 0);
});

test("a pause cannot promote an unstable tail to credit", () => {
  const audio = new ReadingAudio(RATE);
  feed(audio, .28);
  feed(audio, .24, false);
  const pause = audio.snapshot();
  assert.ok(pause.pause);
  const delivered = [];
  const collect = (text, final) => { delivered.push([text, final]); return true; };
  audio.accept(pause, { ...answer(["cat", .1]), stablePrefix: 0 }, .06, collect);
  assert.deepEqual(delivered, []);
  feed(audio, .7, false);
  const last = audio.snapshot();
  assert.ok(last.final);
  audio.accept(last, answer(["cap", .1]), .08, collect);
  assert.deepEqual(delivered, [["cap", true]]);
});

test("a hard time limit retains completed speech with a revised prefix and drops the cut word", () => {
  const audio = new ReadingAudio(RATE);
  feed(audio, 7.2);
  const slice = audio.snapshot();
  assert.ok(slice.final);
  assert.ok(slice.utterance.forced);
  const answers = [];
  const result = answer(["воротись", .36], ["рыбке", 1.26], ["домой", 6.98], ["за", 7.12]);
  audio.accept(slice, { ...result, stablePrefix: 0 }, .08, (text, final) => answers.push([text, final]));
  assert.deepEqual(answers, [["воротись рыбке", true]]);
});

test("a real pause starting just before the live window limit preserves the last word within the server budget", () => {
  for (const rate of [RATE, 44100, 48000]) {
    const audio = new ReadingAudio(rate, () => false, true);
    const voice = Float32Array.from({ length: rate * .02 }, (_, i) => .2 * Math.sin(2 * Math.PI * 180 * i / rate));
    const quiet = new Float32Array(voice.length);
    for (let i = 0; i < 359; i++) audio.push(voice);
    for (let i = 0; i < 11; i++) {
      audio.push(quiet);
      assert.equal(audio.snapshot(), undefined, "no extra partial or premature final");
    }
    audio.push(quiet);
    const last = audio.snapshot();
    assert.ok(last.final && !last.utterance.forced);
    assert.equal(last.voiceEnd, 7.18);
    assert.equal(last.end, 7.42);
    assert.equal(toPcm16(last.samples, rate).length, RATE * 7.4);
    const heard = [];
    audio.accept(last, answer(["сапар", 6.1], ["шегіпті", 6.64], ["артық", 7.34]), .3, text => heard.push(text));
    assert.deepEqual(heard, ["сапар шегіпті"], "keep the ending but reject a token starting in silence");
  }
});

test("speech resuming before a full pause keeps the cut-word guard and starts with the first new frame", () => {
  for (const gap of [0, .02, .22]) {
    const audio = new ReadingAudio(RATE, () => false, true);
    const spoken = gap ? 7.18 : 7.2;
    feed(audio, spoken);
    feed(audio, gap, false);
    if (gap) assert.equal(audio.snapshot(), undefined);
    feed(audio, .5);
    const first = audio.snapshot();
    assert.ok(first.final && first.utterance.forced);
    assert.equal(first.samples.length, spoken * RATE + gap * RATE);
    const heard = [];
    audio.accept(first, answer(["сапар", 6.1], ["шегіпті", 6.64]), .3, text => heard.push(text));
    assert.deepEqual(heard, ["сапар"]);
    feed(audio, 1.2, false);
    const next = audio.snapshot();
    assert.ok(next.final && !next.utterance.forced);
    assert.equal(next.utterance.start, first.samples.length);
    assert.equal(next.voiced, .5 * RATE);
    assert.equal(next.voiceEnd, .5);
    audio.accept(next, answer(["келді", .1]), .3, text => heard.push(text));
    assert.deepEqual(heard, ["сапар", "келді"]);
  }
});

test("a forced end never replays unmatched left context from a trimmed window", async () => {
  const { CtcReading, ReadingPace } = await import("../src/lib/kazakhReadingPace.js");
  const reading = new CtcReading(new ReadingPace());
  reading.closed = [{ text: "cat", start: 2.3, end: 2.6 }];
  const result = reading.read(answer(["fox", .2], ["ran", .9]), 2, 7.2, 0, true, true);
  assert.deepEqual(result, { lostBoundary: true });
});

test("ongoing voice can use an idle server immediately, with normal backoff for a queue or missing telemetry", () => {
  for (const queueMs of [0, 3.5, 5, undefined, NaN]) {
    const audio = new ReadingAudio(RATE);
    const first = nextLook(audio).look;
    feed(audio, .6);
    audio.accept(first, { ...answer(), queueMs }, .6, () => false);
    assert.equal(!!audio.snapshot(), queueMs < 5);
  }
  const audio = new ReadingAudio(RATE);
  const first = nextLook(audio).look;
  feed(audio, .12);
  feed(audio, .4, false);
  feed(audio, .08);
  audio.accept(first, { ...answer(), queueMs: 0 }, .6, () => false);
  assert.equal(audio.snapshot(), undefined, "too little fresh speech to skip backoff");
});

test("long decodes or late windows never lose the adaptive hold even on an empty queue", () => {
  for (const [end, elapsed] of [[.84, .8], [2.5, .58]]) {
    const audio = new ReadingAudio(RATE);
    feed(audio, end);
    const first = audio.snapshot();
    feed(audio, elapsed);
    audio.accept(first, { ...answer(), queueMs: 0 }, elapsed, () => false);
    assert.equal(audio.snapshot(), undefined);
    assert.ok(nextLook(audio).waited >= elapsed * .15 - .02);
  }
});

test("a page, guide pause and stop isolate live mic hints from credit and from later sessions", async t => {
  const streams = [], hints = [];
  let resets = 0;
  class Stream {
    blocks = 0;
    constructor(language, rate, receive) {
      assert.equal(language, "ru");
      assert.equal(rate, RATE);
      this.receive = receive;
    }
    start() { streams.push(this); }
    push(block) { assert.ok(!this.stopped && block.length); this.blocks++; }
    stop() { this.stopped = true; }
  }
  const { client, failures, heard, speak } = await liveReader(t, undefined, {
    Stream, hint: (...args) => hints.push(args), resetHint: () => resets++,
  });
  speak(0.1);
  assert.equal(streams[0].blocks, 5);
  streams[0].receive("мама", false, 0.08);
  client.resetReading();
  assert.ok(streams[0].stopped);
  streams[0].receive("прошлая страница", true, 0.12);
  speak(0.1);
  streams[1].receive("папа", true, 0.08);
  client.pauseInput(true);
  speak(0.1);
  assert.equal(streams[1].blocks, 5);
  assert.ok(streams[1].stopped);
  assert.equal(streams.length, 2);
  client.pauseInput(false);
  streams[1].receive("подсказка", false, 0.12);
  assert.equal(streams[2].blocks, 0);
  speak(0.04);
  streams[2].receive("кот", false, 0.04);
  client.stop();
  streams[2].receive("лишнее", true, 0.08);
  assert.equal(resets, 3);
  assert.ok(streams[2].stopped);
  assert.deepEqual(hints.map(([text, final]) => [text, final]), [["мама", false], ["папа", true], ["кот", false]]);
  assert.ok(hints[2][2] > hints[0][2], "use the full microphone clock after a pause");
  assert.deepEqual(heard, []);
  assert.deepEqual(failures, []);
});

test("a Russian retry drops the old final and uses a fresh short endpoint exactly once", async t => {
  const c = new VerifiedReadingCursor();
  c.setPage(["Бабушка", "испекла", "пирог."], 0, "ru");
  const results = [];
  const { client, calls, failures, speak } = await liveReader(t, undefined, {
    retrying: () => c.awaitingRetry,
    transcript: (...args) => {
      const result = c.confirm(...args);
      results.push(result);
      return result.accepted;
    },
  });
  c.confirm("бабка");
  speak(0.24);
  speak(0.34, false);
  assert.equal(calls.length, 1);
  assert.ok(client.resetReading());
  c.beginRecognition();
  calls[0].resolve(answer(["бабушка", 0.02]));
  await settle();
  assert.equal(results.length, 0, "stale result cannot count for the retry");
  assert.ok(c.awaitingRetry);
  speak(0.24);
  speak(0.24, false);
  assert.equal(calls.length, 1, "no competing pause probe");
  speak(0.10, false);
  assert.equal(calls.length, 2);
  calls[1].resolve(answer(["бабка", 0.02]));
  await settle();
  assert.deepEqual(failures, []);
  assert.equal(results.length, 1);
  assert.equal(results[0].matched, 0);
  assert.deepEqual(results[0].skipped, [0]);
  assert.equal(c.cursor, 1);
});

test("aligned Russian worklet releases each 20 ms packet in the first available render quantum", () => {
  for (const rate of [16000, 44100, 48000, 96000]) {
    const input = Float32Array.from({ length: rate + 19 }, (_, i) => Math.sin(i / 120));
    const output = new Float32Array(input.length);
    let size = 0, blocks = 0;
    capture(rate, input, true, block => {
      if (block === "finished") return;
      output.set(block, size);
      size += block.length;
      if (size <= rate) {
        assert.equal(block.length, rate / 100);
        if (++blocks % 2 === 0) assert.equal(size, rate / 50 * (blocks / 2));
      }
    }, true);
    assert.equal(blocks, 100);
    assert.deepEqual(output, input);
  }
});

test("Kazakh follow-up is earlier only with continuous speech, a warm link and an idle server", () => {
  function firstFull(queueMs, warmup = .08, latency = .1) {
    const audio = new ReadingAudio(RATE, () => false, true);
    audio.noteWarmup(warmup);
    audio.onTentative = () => {};
    const opening = nextLook(audio).look;
    assert.equal(opening.opening, true);
    audio.accept(opening, { ...answer(["бала", .12]), queueMs }, latency, () => assert.fail("an opening is not credit"));
    const probe = nextLook(audio).look;
    assert.equal(probe.final, false);
    return Math.round(probe.end * 1000);
  }
  assert.equal(firstFull(0), 640);
  assert.equal(firstFull(10), 840);
  assert.equal(firstFull(undefined), 840);
  assert.equal(firstFull(0, .5), 840);
  assert.equal(firstFull(0, .08, .26), 840);
});

test("a dropped Kazakh hint socket can resume once after silence, with no audio replay", async t => {
  const streams = [], hints = [];
  class Stream {
    constructor(language, rate, receive) {
      assert.equal(language, "kk");
      this.receive = receive;
      this.blocks = 0;
    }
    start() { streams.push(this); }
    push() { if (!this.disconnected) this.blocks++; }
    stop() { this.disconnected = true; }
  }
  const { speak, heard } = await liveReader(t, undefined, {
    language: "kk", Stream, hint: text => hints.push(text),
  });
  speak(.2);
  streams[0].disconnected = true;
  speak(.1);
  speak(.22, false);
  assert.equal(streams.length, 1);
  speak(.02, false);
  assert.equal(streams.length, 2);
  assert.equal(streams[1].blocks, 0);
  streams[0].receive("ескі", false, .8);
  speak(.12);
  streams[1].receive("жаңа", false, .1);
  assert.deepEqual(hints, ["жаңа"]);
  assert.deepEqual(heard, []);
  streams[1].disconnected = true;
  speak(.72, false);
  assert.equal(streams.length, 2);
});

test("only a slow Kazakh look may trim early, after server agreement and cursor acceptance", () => {
  const sample = answer(["Ол", .25], ["жолға", 1], ["ерте", 1.85], ["шықты", 2.45]);
  function attempt(kazakh, seconds, stablePrefix, accepted) {
    const audio = new ReadingAudio(RATE, undefined, kazakh);
    feed(audio, 3.3);
    const shot = audio.snapshot();
    audio.accept(shot, { ...sample, stablePrefix }, seconds, () => accepted);
    return shot.utterance.offset / RATE;
  }
  const drop = attempt(true, .8, 3, true);
  assert.ok(drop > .55 && drop <= 1.85 - tuning.leftContext, "keeps the last word and its acoustic context");
  assert.equal(attempt(false, .8, 3, true), 0);
  assert.equal(attempt(true, .2, 3, true), 0);
  assert.equal(attempt(true, .8, undefined, true), 0);
  assert.equal(attempt(true, .8, 2, true), 0);
  assert.equal(attempt(true, .8, 3, false), 0);
});

test("a slow Kazakh phrase closes at the sentence pause before the forced cut, never at a short breath", () => {
  function phrase(kazakh, delay, spoken, pause) {
    const audio = new ReadingAudio(RATE, undefined, kazakh);
    feed(audio, 1);
    const opening = audio.snapshot();
    audio.accept(opening, answer(), delay, () => false);
    feed(audio, spoken - 1);
    feed(audio, pause, false);
    return { audio, look: audio.snapshot() };
  }
  assert.ok(!phrase(false, .8, 6, .36).look?.final);
  assert.ok(!phrase(true, .2, 6, .36).look?.final);
  assert.ok(!phrase(true, .8, 1.4, .36).look?.final);
  assert.ok(!phrase(true, .8, 6, .2).look?.final);
  const { audio, look } = phrase(true, .8, 6, .36);
  assert.equal(look.final, true);
  assert.equal(look.utterance.forced, false);
  feed(audio, 1.1);
  const heard = [];
  audio.accept(look, answer(["сапар", 5.1], ["шегіпті", 5.65]), .9, text => heard.push(text));
  assert.deepEqual(heard, ["сапар шегіпті"]);
  const next = audio.snapshot();
  assert.ok(next.utterance.start >= look.utterance.start + look.samples.length);
  assert.equal(next.utterance.reading.contextUntil, 0);
});

for (const language of ["ru","kk","en"]) test(language + " • a dropped live stream rejoins fluent reading once without scoring, replay or clipped words", async t => {
  const streams = [], hints = [];
  class Stream {
    blocks = 0;
    constructor(_, __, receive) { this.receive = receive; }
    start() { streams.push(this); }
    push() { if (!this.disconnected) this.blocks++; }
    stop() { this.disconnected = true; }
  }
  let retrying = false;
  const { speak, calls, heard, failures } = await liveReader(t, undefined, {
    language, Stream, hint: (...args) => hints.push(args), retrying: () => retrying,
  });
  speak(.2);
  streams[0].disconnected = true;
  speak(.58);
  assert.equal(streams.length, 1);
  retrying = true;
  speak(.08);
  assert.equal(streams.length, 1, "a second attempt must not start a new stream mid-word");
  retrying = false;
  speak(.02);
  assert.equal(streams.length, 2);
  assert.equal(streams[1].blocks, 0, "never replay collected PCM into the replacement");
  assert.ok(calls.length && calls.every(call => !call.signal.aborted));
  streams[0].receive("stale result", false, .2);
  speak(.52);
  for (const [text, final, seconds] of [
    ["tail", false, .08], ["one one", false, .12], ["[unk] fox", false, .16],
    ["it was", false, .18], ["it was a fox", false, .22], ["little fox", false, .24],
    ["little", false, .28], ["fox", true, .32], ["walks", false, .5],
  ]) streams[1].receive(text, final, seconds);
  assert.deepEqual(hints.map(([text]) => text), ["", "", "", "", "it was a fox", "little fox", "", "", "walks"]);
  assert.ok(Math.abs(hints.at(-1)[2] - 1.38) < .001, "stream timestamps stay on the original microphone clock");
  streams[1].disconnected = true;
  speak(1.1);
  speak(.3, false);
  assert.equal(streams.length, 2, "recovery remains limited to one per page");
  assert.deepEqual(heard, []);
  assert.deepEqual(failures, []);
});

test("full server agreement at a natural pause rescues a unique noun without accepting a wrong ending", () => {
  for (const count of [undefined, 0, 3, 4, 5]) {
    const audio = new ReadingAudio(RATE, () => false, true);
    const cursor = new VerifiedReadingCursor();
    cursor.setPage(["испеки", "мне", "старая", "колобок"], 0, "ru");
    feed(audio, 2.8);
    feed(audio, 1, false);
    const final = audio.snapshot();
    assert.ok(final.final && !final.utterance.forced);
    let accepted;
    const result = answer(["испеки", .1], ["мне", .88], ["старый", 1.38], ["колобок", 2.1]);
    audio.accept(final, { ...result, stablePrefix: count }, .8, (text, done, stable, attempt) => {
      accepted = cursor.confirm(text, done, stable, attempt);
    });
    assert.equal(cursor.cursor, count === 4 ? 4 : 2);
    assert.equal(accepted.matched, count === 4 ? 3 : 2);
    assert.deepEqual(accepted.skipped, count === 4 ? [2] : []);
  }
});

test("a word retry does not hide a slow connection or an outage in RU, KK and EN", async () => {
  const { liveReadingNotice, engineText } = await import("../src/lib/readerCopy.ts");
  const retry = "Слышу «кот». Повтори «кит».";
  const offline = "Связь пропала. Подожди, пока интернет вернётся.";
  const slow = "Связь медленная. Проверяю прочитанные слова.";
  for (const language of ["ru", "kk", "en"]) {
    const reader = { isListening: true, issue: { word: "кит" }, connectionHint: null, listeningHint: retry };
    assert.equal(liveReadingNotice(language, reader), null, "the guide already shows the retry");
    for (const connectionHint of [offline, slow]) {
      assert.equal(liveReadingNotice(language, { ...reader, connectionHint }), engineText(language, connectionHint));
      assert.equal(liveReadingNotice(language, { ...reader, connectionHint, isListening: false }), null);
    }
    assert.equal(liveReadingNotice(language, { ...reader, issue: null }), engineText(language, retry));
  }
});

test("personal reading time excludes offline blocks, keeps slow speech and respects the guide", async t => {
  // Mount the actual hook once, then drive its microphone events and inspect
  // the same progress snapshots a reading session uses for personal pace.
  const { createRequire } = await import("node:module");
  const path = new URL("../src/hooks/useSpeechReader.ts", import.meta.url);
  const load = createRequire(path);
  const react = load("react");
  const { renderToStaticMarkup } = load("react-dom/server");
  const effects = [];
  let events, reader, elapsed;
  const imports = {
    react: { ...react, useEffect: effect => effects.push(effect), useLayoutEffect: effect => effects.push(effect) },
    "@/lib/serverReading": { ServerReading: class { start(next) { events = next; } resetReading() { return false; } stop() {} pauseInput() {} } },
    "@/lib/localData": { LOCAL_DATA: true },
    "@/lib/recordWave": { canRecordWave: () => true },
    "@/lib/deviceSpeech": { speechLanguage: () => "kk" },
    "@/lib/speechResults": { SpeechResults: class {} },
    "@/lib/readerViewport": {}, "./focusGlide": {},
  };
  const { code } = await transform(readFileSync(path, "utf8"), {
    loader: "ts", format: "cjs", define: { "import.meta.env": "{}" },
  });
  t.mock.timers.enable({ apis: ["Date"], now: 10_000 });
  const module = { exports: {} };
  runInNewContext(code, {
    module, Date, performance, clearTimeout, window: { clearTimeout, setTimeout },
    requestAnimationFrame() { return 1; }, cancelAnimationFrame() {},
    require: name => imports[name] ?? load(name.replace(/^@\//, "../")),
  });
  function Reader() {
    reader = module.exports.useSpeechReader({
      words: ["бір", "кітап"], lang: "kk-KZ", markPage: "story", serverEnabled: true,
      onProgress: snapshot => { elapsed = snapshot.elapsedMs; },
    });
    return null;
  }
  renderToStaticMarkup(react.createElement(Reader));
  for (const effect of effects) {
    const cleanup = effect();
    if (cleanup) t.after(cleanup);
  }
  const tick = ms => t.mock.timers.tick(ms);
  reader.start();
  events.ready();
  tick(1000);
  events.connection("slow");
  tick(1300);
  events.connection(null);
  tick(400);
  events.connection("offline");
  tick(2500);
  reader.pauseForGuide(true);
  tick(500);
  events.connection(null);
  tick(500);
  reader.pauseForGuide(false);
  tick(800);
  events.connection("offline");
  reader.pauseForGuide(true);
  reader.pauseForGuide(false);
  tick(3000);
  events.connection(null);
  tick(500);
  reader.pause();
  assert.equal(elapsed, 4000);
  reader.start();
  events.connection("offline");
  events.ready();
  tick(1200);
  events.connection(null);
  tick(1000);
  reader.pause();
  assert.equal(elapsed, 5000, "starting offline preserves the old page time without counting the outage");
});

test("a limited link can reuse cached hints but never a second upload, a stale result or an extra credit", async t => {
  const events = new EventTarget(), channels = [], seen = [];
  let retrying = false;
  const { client, speak, heard, failures, calls } = await liveReader(t, undefined, {
    events, connection: { effectiveType: "3g" }, language: "kk",
    hint: (...hint) => seen.push(hint), retrying: () => retrying,
    localHints(lang, rate, report) {
      assert.equal(lang, "kk");
      assert.equal(rate, RATE);
      const channel = { report, times: [], push(samples, time) { this.times.push(time); }, stop() { this.stopped = true; } };
      channels.push(channel);
      return channel;
    },
  });
  speak(.12);
  assert.equal(channels.length, 1);
  assert.equal(channels[0].times.length, 6);
  retrying = true;
  channels[0].report("қате", false, .1);
  retrying = false;
  channels[0].report("қыз", false, .12);
  assert.equal(seen.length, 1);
  assert.equal(heard.length + calls.length, 0);
  client.pauseInput(true);
  channels[0].report("ескі", true, .13);
  assert.ok(channels[0].stopped);
  client.pauseInput(false);
  events.dispatchEvent(new Event("offline"));
  speak(.16);
  assert.ok(channels[1].stopped);
  assert.deepEqual(channels[1].times, []);
  events.dispatchEvent(new Event("online"));
  client.resetReading();
  assert.ok(channels[2].stopped);
  channels[2].report("ескі", true, .13);
  channels[3].report("жаңа", false, .15);
  client.stop();
  channels[3].report("ескі", true, .16);
  assert.deepEqual(seen, [["қыз", false, .12], ["жаңа", false, .15]]);
  assert.equal(heard.length + failures.length, 0);
});

test("an absent language or a failing cache cannot block verified 3G speech", async t => {
  const { speak, heard, failures, calls } = await liveReader(t, undefined, {
    connection: { saveData: true }, hint() {},
    localHints() { throw Error("No local storage"); },
  });
  speak(.26);
  speak(1, false);
  assert.equal(calls.length, 1);
  calls[0].resolve(answer(["сказка", .04]));
  await settle();
  assert.ok(heard.includes("сказка"));
  assert.deepEqual(failures, []);
});

test("iOS uses packaged speech from the first sample on an unknown link, including across a slow response", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const display = [], channels = [], states = [];
  let sockets = 0;
  const {client, speak, calls, heard, failures} = await liveReader(t, undefined, {
    language:"kk", preferLocalHints:true, hint: text => display.push(text), status: state => states.push(state),
    Stream: class { start(){ sockets++; } stop(){} push(){} },
    localHints(_, rate, report, unavailable) {
      const local = { report, unavailable, count:0, push() { this.count++; }, stop() { this.ended = true; } };
      channels.push(local);
      return local;
    },
  });
  speak(.24);
  assert.equal(channels[0].count, 12);
  channels[0].report("кітап", false, .24);
  speak(.5, false);
  assert.equal(calls.length, 1);
  t.mock.timers.tick(1250);
  assert.equal(states.at(-1), "slow");
  channels[0].report("кітап оқы", false, .74);
  assert.equal(channels.length, 1);
  assert.deepEqual(display, ["кітап", "кітап оқы"]);
  assert.deepEqual(heard, []);
  channels[0].unavailable();
  assert.equal(sockets, 0);
  calls[0].resolve(answer(["кітап", .04]));
  await settle();
  assert.ok(heard.includes("кітап"));
  assert.ok(!heard.includes("кітап оқы"));
  assert.deepEqual(failures, []);
  client.stop();
});

test("a missing bundled decoder restores the original live hints only on an unrestricted link", async t => {
  const shown = [];
  let fail, local, remote, sockets = 0;
  const {speak} = await liveReader(t, undefined, {
    preferLocalHints:true, hint: text => shown.push(text),
    Stream: class {
      constructor(_lang, _rate, report) { remote = report; }
      start() { sockets++; }
      stop() {} push() {}
    },
    localHints(_lang, _rate, report, unavailable) {
      fail = unavailable; local = report;
      return {push(){}, stop(){}};
    },
  });
  assert.equal(sockets, 0);
  speak(.06);
  fail(); fail();
  local("old", false, .06);
  remote("new", false, .08);
  assert.equal(sockets, 1);
  assert.deepEqual(shown, ["new"]);
});
