const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, readdirSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const test = require("node:test");

// The cache directory is read when guide-voice.js loads.
const cache = mkdtempSync(path.join(tmpdir(), "bookser-voice-cache-"));
process.env.BOOKSER_VOICE_CACHE = cache;
process.env.BOOKSER_GUIDE_PIPER = path.join(cache, "no-piper");
const voice = require("../guide-voice");
test.after(() => rmSync(cache, { recursive: true, force: true }));

const hasFfmpeg = spawnSync(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-version"]).status === 0;

/** An mp3 of `seconds` of tone with `lead` seconds of silence before and after. */
function toneMp3(seconds, lead = 0.2, frequency = 300) {
  const silence = ["-f", "lavfi", "-i", `aevalsrc=0:d=${lead}`];
  const run = spawnSync("ffmpeg", ["-v", "error", ...silence, "-f", "lavfi", "-i", `sine=f=${frequency}:d=${seconds}`, ...silence,
    "-filter_complex", "[0][1][2]concat=n=3:v=0:a=1,aformat=channel_layouts=mono",
    "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k", "-f", "mp3", "pipe:1"], { maxBuffer: 1e7 });
  assert.equal(run.status, 0);
  return run.stdout;
}

/** Duration in seconds and voiced seconds (samples louder than -40 dB) of an mp3. */
function measure(mp3) {
  const run = spawnSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1"], { input: mp3, maxBuffer: 1e8 });
  const samples = run.stdout.length / 2;
  let voiced = 0;
  for (let i = 0; i < samples; i++) if (Math.abs(run.stdout.readInt16LE(i * 2)) > 328) voiced++;
  return { seconds: samples / 8000, voiced: voiced / 8000 };
}

test("teaching speed: Multilingual v2 is asked for 0.75, eleven_v3 gets no speed setting", () => {
  assert.equal(voice.SLOW_SPEED, 0.75);
  assert.deepEqual(voice.elevenRequest("ru", "сло́во", true).voice_settings, { speed: 0.75 });
  assert.equal(voice.elevenRequest("kk", "сөз", true).voice_settings, undefined);
  assert.equal(voice.elevenRequest("en", "word", true).voice_settings, undefined);
  assert.equal(voice.elevenRequest("ru", "слово", false).voice_settings, undefined);
});

test("slow, normal and syllable audio are cached under different keys", () => {
  const keys = new Set([voice.cacheKey("kk", "сөз", false), voice.cacheKey("kk", "сөз", true), voice.cacheKey("kk", "сөз", "syllables")]);
  assert.equal(keys.size, 3);
  assert.equal(voice.cacheKey("ru", "Привет", false), voice.cacheKey("ru", "Привет", "normal"));
});

test("the stress mark reaches ElevenLabs but never Piper", () => {
  assert.equal(voice.speakable("ru", "корзи́нка"), "корзинка");
});

test("the syllable filter trims each clip and puts a gap after all but the last", () => {
  const filter = voice.syllableFilter(3, 0.25);
  assert.equal((filter.match(/silenceremove/gu) ?? []).length, 6);
  assert.equal((filter.match(/apad=pad_dur=0\.25/gu) ?? []).length, 2);
  assert.match(filter, /\[s0\]\[s1\]\[s2\]concat=n=3:v=0:a=1\[out\]$/u);
});

test("eleven_v3 slow audio is the normal line slowed by ffmpeg, then served from the cache", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const original = globalThis.fetch;
  const normal = toneMp3(0.8, 0.05);
  const bodies = [];
  globalThis.fetch = async (_url, init) => { bodies.push(JSON.parse(init.body)); return new Response(normal, { status: 200 }); };
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  try {
    const slow = await voice.synthesizeVoice("kk", "бүркіт", true);
    assert.equal(bodies.length, 1);
    assert.equal(bodies[0].voice_settings, undefined, "v3 is asked at normal speed");
    const ratio = measure(slow).voiced / measure(normal).voiced;
    assert.ok(ratio > 1.15 && ratio < 1.35, "atempo 0.8 makes the word 1.25x longer, got " + ratio.toFixed(2));
    await voice.synthesizeVoice("kk", "бүркіт", true);
    await voice.synthesizeVoice("kk", "бүркіт", false);
    assert.equal(bodies.length, 1, "slow and normal both come from the cache now");
  } finally {
    globalThis.fetch = original;
    delete process.env.ELEVENLABS_API_KEY;
  }
});

test("a word by syllables: each syllable slow, silence trimmed, 250 ms between them, cached once", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
  const original = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (_url, init) => { sent.push(JSON.parse(init.body).text); return new Response(toneMp3(0.3, 0.3), { status: 200 }); };
  process.env.ELEVENLABS_API_KEY = "test-key-never-sent";
  const charged = [];
  try {
    const audio = await voice.synthesizeSyllables("ru", ["кор", "зи́н", "ка"], undefined, chars => { charged.push(chars); return true; });
    assert.deepEqual(sent.sort(), ["зи́н", "ка", "кор"].sort(), "one request per syllable, stress mark kept");
    assert.equal(charged.length, 3, "each syllable asks the budget");
    const { seconds, voiced } = measure(audio);
    // Three trimmed 0.3 s tones and two 0.25 s gaps (mp3 adds a few ms at each edge).
    assert.ok(Math.abs(voiced - 0.9) < 0.12, "voiced " + voiced.toFixed(2));
    assert.ok(Math.abs(seconds - 1.4) < 0.15, "total " + seconds.toFixed(2));
    await voice.synthesizeSyllables("ru", ["кор", "зи́н", "ка"]);
    assert.equal(sent.length, 3, "the joined word is served from the cache");
    assert.ok(readdirSync(path.join(cache, "ru")).length >= 4);
  } finally {
    globalThis.fetch = original;
    delete process.env.ELEVENLABS_API_KEY;
  }
});

test("the speak route takes a syllable list and refuses a malformed one", async () => {
  const { createSpeechServer } = require("../kazakhstan");
  const usage = mkdtempSync(path.join(tmpdir(), "bookser-usage-"));
  const calls = [];
  const server = createSpeechServer({ verifyToken: async () => "family", usageFile: path.join(usage, "usage.sqlite"),
    synthesize: async (...args) => { calls.push(["line", args[1], args[2]]); return Buffer.alloc(500); },
    synthesizeParts: async (...args) => { calls.push(["syllables", args[1]]); return Buffer.alloc(500); } });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const post = body => fetch(`http://127.0.0.1:${server.address().port}/api/speech/speak`, {
    method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ language: "ru", text: "корзинка", syllables: ["кор", "зи́н", "ка"] })).status, 200);
    assert.equal((await post({ language: "ru", text: "корзи́нка", slow: true })).status, 200);
    assert.equal((await post({ language: "ru", text: "корзинка", syllables: ["кор", "<b>"] })).status, 400);
    assert.equal((await post({ language: "ru", text: "корзинка", syllables: Array(13).fill("ка") })).status, 400);
    assert.equal((await post({ language: "ru", text: "корзинка", syllables: [] })).status, 400);
    assert.deepEqual(calls, [["syllables", ["кор", "зи́н", "ка"]], ["line", "корзи́нка", true]]);
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(usage, { recursive: true, force: true });
  }
});
